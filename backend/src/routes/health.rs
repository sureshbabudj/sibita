use crate::{error::AppError, AppState};
use axum::{extract::State, http::StatusCode};
use std::sync::Arc;

pub async fn health(State(state): State<Arc<AppState>>) -> Result<StatusCode, AppError> {
    sqlx::query("SELECT 1")
        .execute(&state.read_db)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "health check failed");
            AppError::ServiceUnavailable
        })?;
    Ok(StatusCode::OK)
}
