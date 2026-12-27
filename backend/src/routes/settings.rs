use crate::{
    audit::{self, AuditEntry, AuditOutcome},
    auth::{check_origin, request_id, require_auth, require_superadmin},
    db,
    error::AppError,
    settings::AppSettings,
    AppState,
};
use axum::{extract::State, http::HeaderMap, Json};
use std::sync::Arc;

pub async fn get_settings(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<AppSettings>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    Ok(Json(state.settings.snapshot()))
}

pub async fn update_settings(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<AppSettings>,
) -> Result<Json<AppSettings>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    let req_id = request_id(&headers);

    body.validate()?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query(
        "INSERT INTO app_settings (
            id, ingest_rate_period_seconds, ingest_rate_burst_size, ingest_dedupe_minutes,
            session_ttl_days, invite_ttl_days, login_rate_max_per_min,
            max_list_limit, webhook_timeout_secs, updated_at
         )
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
            ingest_rate_period_seconds = excluded.ingest_rate_period_seconds,
            ingest_rate_burst_size = excluded.ingest_rate_burst_size,
            ingest_dedupe_minutes = excluded.ingest_dedupe_minutes,
            session_ttl_days = excluded.session_ttl_days,
            invite_ttl_days = excluded.invite_ttl_days,
            login_rate_max_per_min = excluded.login_rate_max_per_min,
            max_list_limit = excluded.max_list_limit,
            webhook_timeout_secs = excluded.webhook_timeout_secs,
            updated_at = datetime('now')",
    )
    .bind(body.ingest_rate_period_seconds as i64)
    .bind(body.ingest_rate_burst_size as i64)
    .bind(body.ingest_dedupe_minutes as i64)
    .bind(body.session_ttl_days as i64)
    .bind(body.invite_ttl_days as i64)
    .bind(body.login_rate_max_per_min as i64)
    .bind(body.max_list_limit as i64)
    .bind(body.webhook_timeout_secs as i64)
    .execute(&mut *tx)
    .await?;

    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: None,
            project_id: None,
            action: "settings.updated",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({
                "note": "updated global runtime settings (rate/burst changes reset active limiter buckets)",
                "ingest_rate_period_seconds": body.ingest_rate_period_seconds,
                "ingest_rate_burst_size": body.ingest_rate_burst_size,
                "ingest_dedupe_minutes": body.ingest_dedupe_minutes,
                "session_ttl_days": body.session_ttl_days,
                "invite_ttl_days": body.invite_ttl_days,
                "login_rate_max_per_min": body.login_rate_max_per_min,
                "max_list_limit": body.max_list_limit,
                "webhook_timeout_secs": body.webhook_timeout_secs,
            })),
        },
    )
    .await?;
    tx.commit().await?;

    state.settings.apply(body.clone());
    Ok(Json(body))
}
