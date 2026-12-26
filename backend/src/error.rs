use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("unauthorized")]
    Unauthorized,
    #[error("{0}")]
    Forbidden(String),
    #[error("{0}")]
    BadRequest(String),
    #[error("not found")]
    NotFound,
    #[error("{0}")]
    Conflict(String),
    #[error("duplicate submission")]
    TooManyRequests,
    #[error("too many requests")]
    RateLimited,
    #[error("service unavailable")]
    ServiceUnavailable,
    #[error("database error: {0}")]
    Database(#[from] sqlx::Error),
}

impl AppError {
    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self::BadRequest(msg.into())
    }

    pub fn conflict(msg: impl Into<String>) -> Self {
        Self::Conflict(msg.into())
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, message) = match &self {
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, self.to_string()),
            Self::Forbidden(_) => (StatusCode::FORBIDDEN, self.to_string()),
            Self::BadRequest(_) => (StatusCode::BAD_REQUEST, self.to_string()),
            Self::NotFound => (StatusCode::NOT_FOUND, self.to_string()),
            Self::Conflict(_) => (StatusCode::CONFLICT, self.to_string()),
            Self::TooManyRequests | Self::RateLimited => {
                (StatusCode::TOO_MANY_REQUESTS, self.to_string())
            }
            Self::ServiceUnavailable => (StatusCode::SERVICE_UNAVAILABLE, self.to_string()),
            Self::Database(err) => {
                if let Some(code) = err.as_database_error().and_then(|d| d.code()) {
                    match code.as_ref() {
                        // SQLite UNIQUE / PRIMARY KEY constraint violation
                        "2067" | "1555" => {
                            return (
                                StatusCode::CONFLICT,
                                Json(json!({ "error": "already exists" })),
                            )
                                .into_response();
                        }
                        // SQLite FOREIGN KEY constraint violation
                        "787" | "1811" => {
                            return (
                                StatusCode::CONFLICT,
                                Json(json!({ "error": "still referenced by existing records" })),
                            )
                                .into_response();
                        }
                        _ => {}
                    }
                }
                tracing::error!(error = %err, "database operation failed");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal server error".to_string(),
                )
            }
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}
