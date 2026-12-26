use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{trim_cap, IngestPayload, TicketPriority},
    notifier::TicketNotification,
    AppState,
};
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    Json,
};
use std::sync::Arc;

pub async fn ingest_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<IngestPayload>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-app-key", &state.app_ingest_key)?;

    // Silently accept honeypot hits without storing or notifying.
    if !payload.website.trim().is_empty() {
        return Ok(StatusCode::CREATED);
    }

    let (project_name, kind_name) =
        db::resolve_project_and_kind(&state.read_db, payload.project_id, payload.kind_id).await?;
    let (status_id, status_name) =
        db::default_status_for_project(&state.read_db, payload.project_id).await?;

    let name = trim_cap(&payload.name, 100);
    let email = trim_cap(&payload.email, 150);
    let message = trim_cap(&payload.message, 1500);
    // Always force initial workflow priority server-side on the public endpoint.
    let priority = TicketPriority::Normal;

    // Deduplicate identical non-blank submissions within the last 5 minutes.
    if !email.is_empty() || !message.is_empty() {
        let dup_count: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM tickets
             WHERE project_id = ? AND email = ? AND message = ?
             AND created_at >= datetime('now', '-5 minutes')",
        )
        .bind(payload.project_id)
        .bind(&email)
        .bind(&message)
        .fetch_one(&state.read_db)
        .await?;

        if dup_count.0 > 0 {
            return Err(AppError::TooManyRequests);
        }
    }

    sqlx::query(
        "INSERT INTO tickets (project_id, kind_id, status_id, name, email, message, priority, priority_rank)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(payload.project_id)
    .bind(payload.kind_id)
    .bind(status_id)
    .bind(&name)
    .bind(&email)
    .bind(&message)
    .bind(priority)
    .bind(priority.rank())
    .execute(&state.write_db)
    .await?;

    state.notifier.enqueue(TicketNotification {
        project: project_name,
        kind: kind_name,
        status: status_name,
        priority,
        name,
        email,
        message,
    });

    Ok(StatusCode::CREATED)
}
