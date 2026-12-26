use crate::{
    audit::{self, AuditEntry, AuditOutcome},
    auth::{
        canonical_email, check_origin, clean_username, request_id, require_auth,
        require_superadmin,
    },
    db,
    error::AppError,
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

#[derive(Debug, Serialize)]
pub struct UserMembershipView {
    pub project_id: i64,
    pub project_name: String,
    pub role: String,
}

#[derive(Debug, Serialize)]
pub struct UserView {
    pub id: i64,
    pub email: String,
    pub username: String,
    pub is_active: bool,
    pub is_superadmin: bool,
    pub created_at: i64,
    pub active_sessions: i64,
    pub memberships: Vec<UserMembershipView>,
}

#[derive(Debug, Deserialize)]
pub struct SetSuperadminPayload {
    pub is_superadmin: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserPayload {
    pub username: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AuditQuery {
    pub limit: Option<u32>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct AuditEventView {
    pub id: i64,
    pub ts: i64,
    pub actor_user_id: Option<i64>,
    pub target_user_id: Option<i64>,
    pub project_id: Option<i64>,
    pub action: String,
    pub outcome: String,
    pub request_id: Option<String>,
    pub detail: Option<String>,
}

pub async fn list_users(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<UserView>>, AppError> {
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;

    let users: Vec<(i64, String, String, i64, i64, i64)> = sqlx::query_as(
        "SELECT id, email, username, is_active, is_superadmin, created_at
         FROM users ORDER BY id ASC",
    )
    .fetch_all(&state.read_db)
    .await?;

    let memberships: Vec<(i64, i64, String, String)> = sqlx::query_as(
        "SELECT pm.user_id, pm.project_id, p.name, pm.role
         FROM project_members pm
         JOIN projects p ON p.id = pm.project_id
         ORDER BY p.name COLLATE NOCASE ASC",
    )
    .fetch_all(&state.read_db)
    .await?;

    let session_counts: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT user_id, COUNT(*) FROM sessions WHERE expires_at > unixepoch() GROUP BY user_id",
    )
    .fetch_all(&state.read_db)
    .await?;

    let out = users
        .into_iter()
        .map(
            |(id, email, username, is_active, is_superadmin, created_at)| {
                let active_sessions = session_counts
                    .iter()
                    .find(|(uid, _)| *uid == id)
                    .map(|(_, c)| *c)
                    .unwrap_or(0);
                let ms = memberships
                    .iter()
                    .filter(|(uid, _, _, _)| *uid == id)
                    .map(|(_, pid, pname, role)| UserMembershipView {
                        project_id: *pid,
                        project_name: pname.clone(),
                        role: role.clone(),
                    })
                    .collect();
                UserView {
                    id,
                    email,
                    username,
                    is_active: is_active == 1,
                    is_superadmin: is_superadmin == 1,
                    created_at,
                    active_sessions,
                    memberships: ms,
                }
            },
        )
        .collect();

    Ok(Json(out))
}

pub async fn disable_user(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(target_id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let target: Option<(i64, i64)> =
        sqlx::query_as("SELECT is_active, is_superadmin FROM users WHERE id = ?")
            .bind(target_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((_is_active, is_superadmin)) = target else {
        return Err(AppError::NotFound);
    };

    if is_superadmin == 1 {
        if let Err(err) = db::check_not_last_active_superadmin(&mut *tx, target_id).await {
            drop(tx);
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(actor.id),
                    target_user_id: Some(target_id),
                    project_id: None,
                    action: "user.disable",
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "last_active_superadmin" })),
                },
            )
            .await;
            return Err(err);
        }
    }

    if let Err(err) = db::check_user_not_last_active_owner(&mut tx, target_id).await {
        drop(tx);
        audit::record_denied(
            &state.write_db,
            AuditEntry {
                actor_user_id: Some(actor.id),
                target_user_id: Some(target_id),
                project_id: None,
                action: "user.disable",
                outcome: AuditOutcome::Denied,
                request_id: Some(&req_id),
                detail: Some(serde_json::json!({ "reason": "last_active_owner" })),
            },
        )
        .await;
        return Err(err);
    }

    // Mandatory session deletion inside the same transaction so re-enabling cannot revive old tokens.
    sqlx::query("UPDATE users SET is_active = 0 WHERE id = ?")
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_id),
            project_id: None,
            action: "user.disable",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn enable_user(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(target_id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let res = sqlx::query("UPDATE users SET is_active = 1 WHERE id = ?")
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_id),
            project_id: None,
            action: "user.enable",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn update_user(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(target_id): Path<i64>,
    Json(body): Json<UpdateUserPayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;
    let req_id = request_id(&headers);

    let next_email = body.email.as_deref().map(canonical_email).transpose()?;
    let next_username = body.username.as_deref().map(clean_username).transpose()?;
    if next_email.is_none() && next_username.is_none() {
        return Err(AppError::bad_request("provide username or email to update"));
    }

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let current: Option<(String, String)> =
        sqlx::query_as("SELECT email, username FROM users WHERE id = ?")
            .bind(target_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((cur_email, cur_username)) = current else {
        return Err(AppError::NotFound);
    };

    let email = next_email.unwrap_or(cur_email);
    let username = next_username.unwrap_or(cur_username);

    sqlx::query("UPDATE users SET email = ?, username = ? WHERE id = ?")
        .bind(&email)
        .bind(&username)
        .bind(target_id)
        .execute(&mut *tx)
        .await?;

    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_id),
            project_id: None,
            action: "user.update",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({
                "email_changed": body.email.is_some(),
                "username_changed": body.username.is_some(),
            })),
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_superadmin(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(target_id): Path<i64>,
    Json(body): Json<SetSuperadminPayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;
    let req_id = request_id(&headers);
    let action = if body.is_superadmin {
        "user.superadmin.grant"
    } else {
        "user.superadmin.revoke"
    };

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM users WHERE id = ?")
        .bind(target_id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    if !body.is_superadmin {
        if let Err(err) = db::check_not_last_active_superadmin(&mut *tx, target_id).await {
            drop(tx);
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(actor.id),
                    target_user_id: Some(target_id),
                    project_id: None,
                    action,
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "last_active_superadmin" })),
                },
            )
            .await;
            return Err(err);
        }
    }

    sqlx::query("UPDATE users SET is_superadmin = ? WHERE id = ?")
        .bind(i64::from(body.is_superadmin))
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_id),
            project_id: None,
            action,
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_user(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(target_id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let target: Option<(i64,)> = sqlx::query_as("SELECT is_superadmin FROM users WHERE id = ?")
        .bind(target_id)
        .fetch_optional(&mut *tx)
        .await?;
    let Some((is_superadmin,)) = target else {
        return Err(AppError::NotFound);
    };

    if is_superadmin == 1 {
        if let Err(err) = db::check_not_last_active_superadmin(&mut *tx, target_id).await {
            drop(tx);
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(actor.id),
                    target_user_id: Some(target_id),
                    project_id: None,
                    action: "user.delete",
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "last_active_superadmin" })),
                },
            )
            .await;
            return Err(err);
        }
    }

    if let Err(err) = db::check_user_not_last_active_owner(&mut tx, target_id).await {
        drop(tx);
        audit::record_denied(
            &state.write_db,
            AuditEntry {
                actor_user_id: Some(actor.id),
                target_user_id: Some(target_id),
                project_id: None,
                action: "user.delete",
                outcome: AuditOutcome::Denied,
                request_id: Some(&req_id),
                detail: Some(serde_json::json!({ "reason": "last_active_owner" })),
            },
        )
        .await;
        return Err(err);
    }

    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_id),
            project_id: None,
            action: "user.delete",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_audit_events(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<AuditQuery>,
) -> Result<Json<Vec<AuditEventView>>, AppError> {
    let actor = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&actor)?;

    let limit = i64::from(query.limit.unwrap_or(100).clamp(1, 200));
    let out = sqlx::query_as::<_, AuditEventView>(
        "SELECT id, ts, actor_user_id, target_user_id, project_id, action, outcome, request_id, detail
         FROM audit_events
         ORDER BY id DESC
         LIMIT ?",
    )
    .bind(limit)
    .fetch_all(&state.read_db)
    .await?;

    Ok(Json(out))
}
