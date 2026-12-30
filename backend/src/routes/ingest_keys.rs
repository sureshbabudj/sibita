use crate::{
    audit::{self, AuditEntry, AuditOutcome},
    auth::{check_origin, generate_token, request_id, require_auth, require_project_role, Role},
    db,
    error::AppError,
    AppState,
};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    Json,
};
use serde::Serialize;
use std::sync::Arc;

/// Current key plus the previous one while consumers are being moved over.
const MAX_KEYS_PER_PROJECT: i64 = 2;

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct IngestKeyView {
    pub id: i64,
    pub secret: String,
    pub created_at: String,
    pub last_used_at: Option<String>,
}

pub async fn list_ingest_keys(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
) -> Result<
    (
        [(header::HeaderName, &'static str); 1],
        Json<Vec<IngestKeyView>>,
    ),
    AppError,
> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;

    let keys = sqlx::query_as(
        "SELECT id, secret, created_at, last_used_at FROM project_ingest_keys
         WHERE project_id = ? ORDER BY id DESC",
    )
    .bind(project_id)
    .fetch_all(&state.read_db)
    .await?;

    Ok(([(header::CACHE_CONTROL, "no-store")], Json(keys)))
}

pub async fn create_ingest_key(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);
    let secret = format!("sbk_{}", generate_token()?);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }
    let (count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM project_ingest_keys WHERE project_id = ?")
            .bind(project_id)
            .fetch_one(&mut *tx)
            .await?;
    if count >= MAX_KEYS_PER_PROJECT {
        return Err(AppError::conflict(
            "revoke the old key before rotating again",
        ));
    }

    sqlx::query("INSERT INTO project_ingest_keys (project_id, secret) VALUES (?, ?)")
        .bind(project_id)
        .bind(&secret)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: None,
            project_id: Some(project_id),
            action: "ingest_key.create",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::CREATED)
}

pub async fn revoke_ingest_key(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, key_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let deleted = sqlx::query("DELETE FROM project_ingest_keys WHERE id = ? AND project_id = ?")
        .bind(key_id)
        .bind(project_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::NotFound);
    }
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: None,
            project_id: Some(project_id),
            action: "ingest_key.revoke",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "key_id": key_id })),
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}
