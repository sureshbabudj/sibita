use crate::{
    auth::{check_secret, client_ip, ct_eq},
    db,
    error::AppError,
    models::{trim_cap, IngestPayload, TicketPriority},
    notifier::{NotificationEvent, TicketNotification},
    AppState,
};
use axum::{
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde_json::json;
use std::{net::SocketAddr, sync::Arc};

/// Accepts the optional instance-wide key, or a key belonging to the target project.
async fn check_ingest_key(
    state: &AppState,
    headers: &HeaderMap,
    project_id: i64,
) -> Result<(), AppError> {
    if let Some(global) = &state.app_ingest_key {
        if check_secret(headers, "x-app-key", global).is_ok() {
            return Ok(());
        }
    }
    let provided = headers
        .get("x-app-key")
        .and_then(|v| v.to_str().ok())
        .ok_or(AppError::Unauthorized)?;

    let keys: Vec<(i64, String, bool)> = sqlx::query_as(
        "SELECT id, secret,
                last_used_at IS NULL OR last_used_at < datetime('now', '-1 minute')
         FROM project_ingest_keys WHERE project_id = ?",
    )
    .bind(project_id)
    .fetch_all(&state.read_db)
    .await?;
    let (id, _, stale) = keys
        .into_iter()
        .find(|(_, secret, _)| ct_eq(provided.as_bytes(), secret.as_bytes()))
        .ok_or(AppError::Unauthorized)?;

    // Written at most once a minute per key to keep ingest mostly read-only.
    if stale {
        sqlx::query("UPDATE project_ingest_keys SET last_used_at = datetime('now') WHERE id = ?")
            .bind(id)
            .execute(&state.write_db)
            .await?;
    }
    Ok(())
}

pub async fn ingest_ticket(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(payload): Json<IngestPayload>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let ip = client_ip(&headers, Some(peer), state.trust_proxy_headers);
    state.settings.ingest_limiter.check(&ip)?;
    check_ingest_key(&state, &headers, payload.project_id).await?;

    // Silently accept honeypot hits without storing or notifying.
    if !payload.website.trim().is_empty() {
        return Ok((
            StatusCode::CREATED,
            Json(json!({"status": "accepted", "stored": false, "reason": "honeypot"})),
        ));
    }

    let (project_name, kind_name) =
        db::resolve_project_and_kind(&state.read_db, payload.project_id, payload.kind_id).await?;
    let (status_id, status_name) =
        db::default_status_for_project(&state.read_db, payload.project_id).await?;
    let status_key: String = sqlx::query_scalar("SELECT key FROM statuses WHERE id = ?")
        .bind(status_id)
        .fetch_optional(&state.read_db)
        .await?
        .unwrap_or_default();

    let name = trim_cap(&payload.name, 100);
    let email = trim_cap(&payload.email, 150);
    let description = trim_cap(&payload.description, 2000);
    let raw_title = trim_cap(&payload.title, 160);
    let title = if !raw_title.is_empty() {
        raw_title
    } else if !description.is_empty() {
        let first = description.lines().next().unwrap_or(&description);
        trim_cap(first, 160)
    } else if !name.is_empty() {
        name.clone()
    } else {
        "Untitled issue".to_string()
    };
    // Always force initial workflow priority server-side on the public endpoint.
    let priority = TicketPriority::Normal;

    // Deduplicate identical non-blank submissions within the configured window (0 disables).
    let dedupe_minutes = state.settings.snapshot().ingest_dedupe_minutes;
    if dedupe_minutes > 0 && (!email.is_empty() || !description.is_empty() || !title.is_empty()) {
        let window = format!("-{dedupe_minutes} minutes");
        let dup_count: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM tickets
             WHERE project_id = ? AND email = ? AND title = ? AND description = ?
             AND created_at >= datetime('now', ?)",
        )
        .bind(payload.project_id)
        .bind(&email)
        .bind(&title)
        .bind(&description)
        .bind(&window)
        .fetch_one(&state.read_db)
        .await?;

        if dup_count.0 > 0 {
            return Ok((
                StatusCode::CREATED,
                Json(json!({"status": "duplicate", "stored": false})),
            ));
        }
    }

    sqlx::query(
        "INSERT INTO tickets (project_id, kind_id, status_id, name, email, title, description, priority, priority_rank)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(payload.project_id)
    .bind(payload.kind_id)
    .bind(status_id)
    .bind(&name)
    .bind(&email)
    .bind(&title)
    .bind(&description)
    .bind(priority)
    .bind(priority.rank())
    .execute(&state.write_db)
    .await?;

    state.notifier.enqueue(TicketNotification {
        event: NotificationEvent::Created,
        project_id: payload.project_id,
        project: project_name,
        kind: kind_name,
        status: status_name,
        status_key,
        old_status: None,
        priority,
        name,
        email,
        title,
        description,
        assignee_id: None,
        assignee_username: None,
        actor_user_id: None,
        comment_author: None,
    });

    Ok((
        StatusCode::CREATED,
        Json(json!({"status": "accepted", "stored": true})),
    ))
}
