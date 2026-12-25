use crate::db::Ticket;
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::SqlitePool;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub discord_webhook: String,
    pub admin_secret: String,
    pub app_ingest_key: String,
    pub http: reqwest::Client,
}

#[derive(Deserialize)]
pub struct IngestPayload {
    pub app: String,
    pub kind: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub message: String,
    #[serde(default = "default_status")]
    pub status: String,
    #[serde(default = "default_priority")]
    pub priority: String,
    #[serde(default)]
    pub website: String, // Hidden honeypot field (must be empty)
}

fn default_status() -> String {
    "new".into()
}

fn default_priority() -> String {
    "normal".into()
}

#[derive(Deserialize)]
pub struct ListParams {
    pub app: Option<String>,
    pub status: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdatePayload {
    pub app: Option<String>,
    pub kind: Option<String>,
    pub name: Option<String>,
    pub email: Option<String>,
    pub message: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
}

fn check_admin(headers: &HeaderMap, secret: &str) -> bool {
    headers
        .get("x-admin-secret")
        .and_then(|v| v.to_str().ok())
        .map(|v| v == secret)
        .unwrap_or(false)
}

pub async fn ingest_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<IngestPayload>,
) -> StatusCode {
    let key_ok = headers
        .get("x-app-key")
        .and_then(|v| v.to_str().ok())
        .map(|v| v == state.app_ingest_key)
        .unwrap_or(false);
    if !key_ok {
        return StatusCode::UNAUTHORIZED;
    }

    if !payload.website.trim().is_empty() || payload.app.trim().is_empty() {
        return StatusCode::BAD_REQUEST;
    }

    let app = payload.app.trim().chars().take(64).collect::<String>();
    let kind = payload.kind.trim().chars().take(32).collect::<String>();
    let name = payload.name.trim().chars().take(100).collect::<String>();
    let email = payload.email.trim().chars().take(150).collect::<String>();
    let message = payload.message.trim().chars().take(1500).collect::<String>();
    let status = if payload.status.trim().is_empty() {
        "new".to_string()
    } else {
        payload.status.trim().chars().take(24).collect::<String>()
    };
    let priority = if payload.priority.trim().is_empty() {
        "normal".to_string()
    } else {
        payload.priority.trim().chars().take(24).collect::<String>()
    };

    // Deduplicate identical submissions within the last 5 minutes
    let dup_count: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM tickets
         WHERE app = ? AND email = ? AND message = ?
         AND created_at >= datetime('now', '-5 minutes')",
    )
    .bind(&app)
    .bind(&email)
    .bind(&message)
    .fetch_one(&state.db)
    .await
    .unwrap_or((0,));

    if dup_count.0 > 0 {
        return StatusCode::TOO_MANY_REQUESTS;
    }

    let res = sqlx::query(
        "INSERT INTO tickets (app, kind, name, email, message, status, priority)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&app)
    .bind(&kind)
    .bind(&name)
    .bind(&email)
    .bind(&message)
    .bind(&status)
    .bind(&priority)
    .execute(&state.db)
    .await;

    if res.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR;
    }

    // Forward to Discord in background
    let webhook = state.discord_webhook.clone();
    let http = state.http.clone();
    tokio::spawn(async move {
        if webhook.is_empty() {
            return;
        }
        let content = format!(
            "**[{}]** `{}` ({} / {})\n**From:** {} ({})\n{}",
            app,
            kind,
            status,
            priority,
            if name.is_empty() { "Anonymous" } else { &name },
            if email.is_empty() { "No email" } else { &email },
            message
        );
        let _ = http
            .post(&webhook)
            .json(&json!({ "content": content }))
            .send()
            .await;
    });

    StatusCode::CREATED
}

pub async fn list_tickets(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<ListParams>,
) -> Result<Json<Vec<Ticket>>, StatusCode> {
    if !check_admin(&headers, &state.admin_secret) {
        return Err(StatusCode::UNAUTHORIZED);
    }

    let app_filter = params.app.unwrap_or_default();
    let status_filter = params.status.unwrap_or_default();

    let rows = sqlx::query_as::<_, Ticket>(
        "SELECT id, app, kind, name, email, message, status, priority, created_at
         FROM tickets
         WHERE (? = '' OR app = ?) AND (? = '' OR status = ?)
         ORDER BY CASE priority WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, id DESC
         LIMIT 500",
    )
    .bind(&app_filter)
    .bind(&app_filter)
    .bind(&status_filter)
    .bind(&status_filter)
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(rows))
}

pub async fn update_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdatePayload>,
) -> StatusCode {
    if !check_admin(&headers, &state.admin_secret) {
        return StatusCode::UNAUTHORIZED;
    }

    let res = sqlx::query(
        "UPDATE tickets SET
            app = COALESCE(?, app),
            kind = COALESCE(?, kind),
            name = COALESCE(?, name),
            email = COALESCE(?, email),
            message = COALESCE(?, message),
            status = COALESCE(?, status),
            priority = COALESCE(?, priority)
         WHERE id = ?",
    )
    .bind(body.app)
    .bind(body.kind)
    .bind(body.name)
    .bind(body.email)
    .bind(body.message)
    .bind(body.status)
    .bind(body.priority)
    .bind(id)
    .execute(&state.db)
    .await;

    if res.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR;
    }
    StatusCode::OK
}

pub async fn delete_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> StatusCode {
    if !check_admin(&headers, &state.admin_secret) {
        return StatusCode::UNAUTHORIZED;
    }
    let _ = sqlx::query("DELETE FROM tickets WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await;
    StatusCode::NO_CONTENT
}
