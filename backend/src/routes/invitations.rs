use crate::{
    audit::{self, AuditEntry, AuditOutcome},
    auth::{
        canonical_email, check_origin, clean_username, client_ip, derive_public_origin,
        generate_token, hash_password, hash_token, request_id, require_auth, require_project_role,
        unix_now, validate_password, Role,
    },
    db,
    error::AppError,
    AppState,
};
use axum::{
    extract::{ConnectInfo, Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use std::{net::SocketAddr, sync::Arc};

#[derive(Debug, Serialize)]
pub struct InvitationView {
    pub id: i64,
    pub project_id: i64,
    pub email: String,
    pub role: String,
    pub expires_at: i64,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct CreatedInvitationResponse {
    pub invitation: InvitationView,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invite_token: Option<String>,
    pub email_sent: bool,
}

#[derive(Debug, Deserialize)]
pub struct CreateInvitationPayload {
    pub email: String,
    pub role: Role,
}

#[derive(Debug, Deserialize)]
pub struct TokenPayload {
    pub token: String,
}

#[derive(Debug, Serialize)]
pub struct PreviewInvitationResponse {
    pub email: String,
    pub project_name: String,
    pub role: String,
    pub expires_at: i64,
    pub existing_user: bool,
}

#[derive(Debug, Deserialize)]
pub struct AcceptInvitationPayload {
    pub token: String,
    pub username: Option<String>,
    pub password: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AcceptInvitationResponse {
    pub project_id: i64,
    pub role: String,
    pub requires_login: bool,
}

fn sensitive_response(status: StatusCode, body: Response) -> Response {
    let mut resp = body;
    *resp.status_mut() = status;
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp.headers_mut().insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    resp
}

pub async fn list_project_invitations(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
) -> Result<Json<Vec<InvitationView>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;

    let rows: Vec<(i64, i64, String, String, i64, i64)> = sqlx::query_as(
        "SELECT id, project_id, email, role, expires_at, created_at
         FROM invitations
         WHERE project_id = ? AND accepted_at IS NULL AND expires_at > unixepoch()
         ORDER BY id DESC",
    )
    .bind(project_id)
    .fetch_all(&state.read_db)
    .await?;

    Ok(Json(
        rows.into_iter()
            .map(
                |(id, project_id, email, role, expires_at, created_at)| InvitationView {
                    id,
                    project_id,
                    email,
                    role,
                    expires_at,
                    created_at,
                },
            )
            .collect(),
    ))
}

pub async fn create_invitation(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Json(body): Json<CreateInvitationPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);

    let email = canonical_email(&body.email)?;
    let role_str = body.role.as_str();
    let raw_token = generate_token()?;
    let token_hash = hash_token(&raw_token);
    let now = unix_now();
    let expires_at = now + state.settings.snapshot().invite_ttl_secs();
    let invite_ttl_days = state.settings.snapshot().invite_ttl_days;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let project_name: Option<(String,)> = sqlx::query_as("SELECT name FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(&mut *tx)
        .await?;
    let Some((project_name,)) = project_name else {
        return Err(AppError::NotFound);
    };

    // Remove expired unaccepted invite so re-inviting before the 300 s cleanup tick succeeds.
    sqlx::query(
        "DELETE FROM invitations
         WHERE project_id = ? AND email = ? COLLATE NOCASE
           AND accepted_at IS NULL AND expires_at <= ?",
    )
    .bind(project_id)
    .bind(&email)
    .bind(now)
    .execute(&mut *tx)
    .await?;

    let id = sqlx::query(
        "INSERT INTO invitations (project_id, email, role, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(project_id)
    .bind(&email)
    .bind(role_str)
    .bind(&token_hash)
    .bind(expires_at)
    .bind(now)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: None,
            project_id: Some(project_id),
            action: "invite.create",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "role": role_str, "invite_id": id })),
        },
    )
    .await?;
    tx.commit().await?;

    let origin = derive_public_origin(&headers, &state.allowed_origins);
    let invite_url = format!("{origin}/invite#{raw_token}");
    let email_sent = match crate::notifier::send_invitation_email(
        &state.read_db,
        project_id,
        &project_name,
        &email,
        role_str,
        &invite_url,
        invite_ttl_days.into(),
    )
    .await
    {
        Ok(sent) => sent,
        Err(err) => {
            tracing::warn!(error = %err, project_id, invite_id = id, "failed to send invitation email");
            false
        }
    };

    Ok(sensitive_response(
        StatusCode::CREATED,
        Json(CreatedInvitationResponse {
            invitation: InvitationView {
                id,
                project_id,
                email,
                role: role_str.into(),
                expires_at,
                created_at: now,
            },
            // Only return the raw token when email delivery was skipped or failed.
            invite_token: if email_sent { None } else { Some(raw_token) },
            email_sent,
        })
        .into_response(),
    ))
}

pub async fn revoke_invitation(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, invite_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let res = sqlx::query("DELETE FROM invitations WHERE id = ? AND project_id = ?")
        .bind(invite_id)
        .bind(project_id)
        .execute(&mut *tx)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: None,
            project_id: Some(project_id),
            action: "invite.revoke",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "invite_id": invite_id })),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn preview_invitation(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<TokenPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let ip = client_ip(&headers, Some(peer), state.trust_proxy_headers);
    state.settings.invite_limiter.check(&format!("ip:{ip}"))?;

    let token_hash = hash_token(body.token.trim());
    let now = unix_now();
    let row: Option<(String, String, String, i64)> = sqlx::query_as(
        "SELECT i.email, p.name, i.role, i.expires_at
         FROM invitations i
         JOIN projects p ON p.id = i.project_id
         WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?",
    )
    .bind(&token_hash)
    .bind(now)
    .fetch_optional(&state.read_db)
    .await?;

    let Some((email, project_name, role, expires_at)) = row else {
        return Err(AppError::NotFound);
    };
    let existing: Option<(i64,)> = sqlx::query_as("SELECT id FROM users WHERE email = ?")
        .bind(&email)
        .fetch_optional(&state.read_db)
        .await?;

    Ok(sensitive_response(
        StatusCode::OK,
        Json(PreviewInvitationResponse {
            email,
            project_name,
            role,
            expires_at,
            existing_user: existing.is_some(),
        })
        .into_response(),
    ))
}

pub async fn accept_invitation(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<AcceptInvitationPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let ip = client_ip(&headers, Some(peer), state.trust_proxy_headers);
    state.settings.invite_limiter.check(&format!("ip:{ip}"))?;
    let req_id = request_id(&headers);

    let token_hash = hash_token(body.token.trim());
    let now = unix_now();

    let invite: Option<(i64, i64, String, String)> = sqlx::query_as(
        "SELECT id, project_id, email, role
         FROM invitations
         WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?",
    )
    .bind(&token_hash)
    .bind(now)
    .fetch_optional(&state.read_db)
    .await?;

    let Some((invite_id, project_id, invite_email, role)) = invite else {
        return Err(AppError::NotFound);
    };

    let existing_user: Option<(i64,)> = sqlx::query_as("SELECT id FROM users WHERE email = ?")
        .bind(&invite_email)
        .fetch_optional(&state.read_db)
        .await?;

    // Branch B: existing user MUST be signed in as that exact canonical email (hijack guard).
    if let Some((existing_id,)) = existing_user {
        let session_user = require_auth(&state.read_db, &headers).await?;
        if session_user.id != existing_id || session_user.email != invite_email {
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(session_user.id),
                    target_user_id: Some(existing_id),
                    project_id: Some(project_id),
                    action: "invite.accept",
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "email_mismatch" })),
                },
            )
            .await;
            return Err(AppError::Forbidden(
                "sign in with the invited email address to accept this invitation".into(),
            ));
        }

        let mut tx = db::begin_immediate(&state.write_db).await?;
        let updated = sqlx::query(
            "UPDATE invitations
             SET accepted_at = ?
             WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?",
        )
        .bind(now)
        .bind(&token_hash)
        .bind(now)
        .execute(&mut *tx)
        .await?;
        if updated.rows_affected() != 1 {
            return Err(AppError::conflict("invitation already used or expired"));
        }

        sqlx::query(
            "INSERT INTO project_members (project_id, user_id, role)
             VALUES (?, ?, ?)
             ON CONFLICT(project_id, user_id) DO NOTHING",
        )
        .bind(project_id)
        .bind(existing_id)
        .bind(&role)
        .execute(&mut *tx)
        .await?;

        audit::record(
            &mut *tx,
            AuditEntry {
                actor_user_id: Some(existing_id),
                target_user_id: Some(existing_id),
                project_id: Some(project_id),
                action: "invite.accept",
                outcome: AuditOutcome::Allowed,
                request_id: Some(&req_id),
                detail: Some(
                    serde_json::json!({ "invite_id": invite_id, "branch": "existing_user" }),
                ),
            },
        )
        .await?;
        tx.commit().await?;

        return Ok(sensitive_response(
            StatusCode::OK,
            Json(AcceptInvitationResponse {
                project_id,
                role,
                requires_login: false,
            })
            .into_response(),
        ));
    }

    // Branch A: new user — validate username + password and hash BEFORE opening BEGIN IMMEDIATE.
    let username = clean_username(body.username.as_deref().unwrap_or(""))?;
    let password = body.password.unwrap_or_default();
    validate_password(&password)?;
    let password_hash = hash_password(Arc::clone(&state.password_hash_limit), password).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let updated = sqlx::query(
        "UPDATE invitations
         SET accepted_at = ?
         WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?",
    )
    .bind(now)
    .bind(&token_hash)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() != 1 {
        return Err(AppError::conflict("invitation already used or expired"));
    }

    let user_id = sqlx::query(
        "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
         VALUES (?, ?, ?, 1, 0, ?)",
    )
    .bind(&invite_email)
    .bind(&username)
    .bind(&password_hash)
    .bind(now)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)")
        .bind(project_id)
        .bind(user_id)
        .bind(&role)
        .execute(&mut *tx)
        .await?;

    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user_id),
            target_user_id: Some(user_id),
            project_id: Some(project_id),
            action: "invite.accept",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "invite_id": invite_id, "branch": "new_user" })),
        },
    )
    .await?;
    tx.commit().await?;

    Ok(sensitive_response(
        StatusCode::CREATED,
        Json(AcceptInvitationResponse {
            project_id,
            role,
            requires_login: true,
        })
        .into_response(),
    ))
}
