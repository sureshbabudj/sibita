use crate::{
    audit::{self, AuditEntry, AuditOutcome},
    auth::{
        self, build_session_cookie, canonical_email, check_origin, clean_username,
        clear_session_cookie, client_ip, derive_public_origin, generate_token, hash_password,
        hash_token, request_id, require_auth, unix_now, validate_password, verify_password,
    },
    db,
    error::AppError,
    AppState,
};
use axum::{
    extract::{ConnectInfo, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use std::{net::SocketAddr, sync::Arc};

#[derive(Debug, Deserialize)]
pub struct LoginPayload {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordPayload {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Deserialize)]
pub struct ForgotPasswordPayload {
    pub email: String,
}

#[derive(Debug, Deserialize)]
pub struct ResetPasswordPayload {
    pub token: String,
    pub new_password: String,
}

const PASSWORD_RESET_TTL_MINUTES: u64 = 60;
const PASSWORD_RESET_TTL_SECS: i64 = (PASSWORD_RESET_TTL_MINUTES * 60) as i64;

#[derive(Debug, Deserialize)]
pub struct UpdateMePayload {
    pub username: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DeleteMePayload {
    pub current_password: String,
}

#[derive(Debug, Serialize)]
pub struct MembershipView {
    pub project_id: i64,
    pub project_name: String,
    pub role: String,
}

#[derive(Debug, Serialize)]
pub struct MeResponse {
    pub id: i64,
    pub email: String,
    pub username: String,
    pub is_superadmin: bool,
    pub memberships: Vec<MembershipView>,
}

fn no_store_json(status: StatusCode, body: Response) -> Response {
    let mut resp = body;
    *resp.status_mut() = status;
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    resp
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<LoginPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;

    let req_id = request_id(&headers);
    let ip = client_ip(&headers, Some(peer), state.trust_proxy_headers);
    let email = canonical_email(&body.email).unwrap_or_default();

    // Rate-limit strictly before Argon2id / semaphore acquisition.
    state.settings.auth_limiter.check(&format!("ip:{ip}"))?;
    if !email.is_empty() {
        state
            .settings
            .auth_limiter
            .check(&format!("email:{email}"))?;
    }

    if email.is_empty() || body.password.is_empty() {
        let _ = verify_password(
            Arc::clone(&state.password_hash_limit),
            body.password,
            state.dummy_password_hash.clone(),
        )
        .await?;
        tracing::warn!(request_id = %req_id, ip = %ip, "login failed (invalid input)");
        return Err(AppError::Unauthorized);
    }

    let row: Option<(i64, String, String, String, i64, i64)> = sqlx::query_as(
        "SELECT id, email, username, password_hash, is_active, is_superadmin
         FROM users WHERE email = ?",
    )
    .bind(&email)
    .fetch_optional(&state.read_db)
    .await?;

    let Some((user_id, user_email, username, password_hash, is_active, is_superadmin)) = row else {
        // Unknown email: run dummy Argon2id hash for uniform timing.
        let _ = verify_password(
            Arc::clone(&state.password_hash_limit),
            body.password,
            state.dummy_password_hash.clone(),
        )
        .await?;
        tracing::warn!(request_id = %req_id, ip = %ip, "login failed (unknown account)");
        return Err(AppError::Unauthorized);
    };

    // Disabled accounts MUST still run real Argon2id verification, then ignore the result.
    let password_ok = verify_password(
        Arc::clone(&state.password_hash_limit),
        body.password,
        password_hash,
    )
    .await?;

    if is_active != 1 || !password_ok {
        tracing::warn!(
            request_id = %req_id,
            ip = %ip,
            disabled = is_active != 1,
            "login failed"
        );
        return Err(AppError::Unauthorized);
    }

    let raw_token = generate_token()?;
    let token_hash = hash_token(&raw_token);
    let now = unix_now();
    let session_ttl_secs = state.settings.snapshot().session_ttl_secs();
    let expires_at = now + session_ttl_secs;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query(
        "INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(user_id)
    .bind(&token_hash)
    .bind(expires_at)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user_id),
            target_user_id: Some(user_id),
            project_id: None,
            action: "login.success",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    let memberships = fetch_memberships(&state.read_db, user_id).await?;
    let mut resp = no_store_json(
        StatusCode::OK,
        Json(MeResponse {
            id: user_id,
            email: user_email,
            username,
            is_superadmin: is_superadmin == 1,
            memberships,
        })
        .into_response(),
    );
    resp.headers_mut().insert(
        header::SET_COOKIE,
        build_session_cookie(&raw_token, state.cookie_secure, session_ttl_secs),
    );
    Ok(resp)
}

pub async fn logout(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let req_id = request_id(&headers);

    if let Some(raw_token) = auth::extract_session_token(&headers) {
        let token_hash = hash_token(&raw_token);
        let mut tx = db::begin_immediate(&state.write_db).await?;
        let owner: Option<(i64,)> =
            sqlx::query_as("SELECT user_id FROM sessions WHERE token_hash = ?")
                .bind(&token_hash)
                .fetch_optional(&mut *tx)
                .await?;
        sqlx::query("DELETE FROM sessions WHERE token_hash = ?")
            .bind(&token_hash)
            .execute(&mut *tx)
            .await?;
        if let Some((user_id,)) = owner {
            audit::record(
                &mut *tx,
                AuditEntry {
                    actor_user_id: Some(user_id),
                    target_user_id: Some(user_id),
                    project_id: None,
                    action: "session.revoke",
                    outcome: AuditOutcome::Allowed,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "scope": "single" })),
                },
            )
            .await?;
        }
        tx.commit().await?;
    }

    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        clear_session_cookie(state.cookie_secure),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    Ok(resp)
}

pub async fn logout_all(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: Some(user.id),
            project_id: None,
            action: "session.revoke",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "scope": "all" })),
        },
    )
    .await?;
    tx.commit().await?;

    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        clear_session_cookie(state.cookie_secure),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    Ok(resp)
}

pub async fn me(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    let memberships = fetch_memberships(&state.read_db, user.id).await?;
    Ok(no_store_json(
        StatusCode::OK,
        Json(MeResponse {
            id: user.id,
            email: user.email,
            username: user.username,
            is_superadmin: user.is_superadmin,
            memberships,
        })
        .into_response(),
    ))
}

pub async fn update_me(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<UpdateMePayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let req_id = request_id(&headers);

    let next_email = body.email.as_deref().map(canonical_email).transpose()?;
    let next_username = body.username.as_deref().map(clean_username).transpose()?;
    if next_email.is_none() && next_username.is_none() {
        return Err(AppError::bad_request("provide username or email to update"));
    }

    let email = next_email.unwrap_or_else(|| user.email.clone());
    let username = next_username.unwrap_or_else(|| user.username.clone());

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query("UPDATE users SET email = ?, username = ? WHERE id = ?")
        .bind(&email)
        .bind(&username)
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: Some(user.id),
            project_id: None,
            action: "account.update",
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

    let memberships = fetch_memberships(&state.read_db, user.id).await?;
    Ok(no_store_json(
        StatusCode::OK,
        Json(MeResponse {
            id: user.id,
            email,
            username,
            is_superadmin: user.is_superadmin,
            memberships,
        })
        .into_response(),
    ))
}

pub async fn delete_me(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<DeleteMePayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let req_id = request_id(&headers);

    let (current_hash,): (String,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?")
        .bind(user.id)
        .fetch_one(&state.read_db)
        .await?;

    let ok = verify_password(
        Arc::clone(&state.password_hash_limit),
        body.current_password,
        current_hash,
    )
    .await?;
    if !ok {
        audit::record_denied(
            &state.write_db,
            AuditEntry {
                actor_user_id: Some(user.id),
                target_user_id: Some(user.id),
                project_id: None,
                action: "account.delete",
                outcome: AuditOutcome::Denied,
                request_id: Some(&req_id),
                detail: Some(serde_json::json!({ "reason": "wrong_current_password" })),
            },
        )
        .await;
        return Err(AppError::Unauthorized);
    }

    let mut tx = db::begin_immediate(&state.write_db).await?;
    if user.is_superadmin {
        if let Err(err) = db::check_not_last_active_superadmin(&mut *tx, user.id).await {
            drop(tx);
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(user.id),
                    target_user_id: Some(user.id),
                    project_id: None,
                    action: "account.delete",
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "last_active_superadmin" })),
                },
            )
            .await;
            return Err(err);
        }
    }

    if let Err(err) = db::check_user_not_last_active_owner(&mut tx, user.id).await {
        drop(tx);
        audit::record_denied(
            &state.write_db,
            AuditEntry {
                actor_user_id: Some(user.id),
                target_user_id: Some(user.id),
                project_id: None,
                action: "account.delete",
                outcome: AuditOutcome::Denied,
                request_id: Some(&req_id),
                detail: Some(serde_json::json!({ "reason": "last_active_owner" })),
            },
        )
        .await;
        return Err(err);
    }

    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: Some(user.id),
            project_id: None,
            action: "account.delete",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        clear_session_cookie(state.cookie_secure),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    Ok(resp)
}

pub async fn change_password(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<ChangePasswordPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let req_id = request_id(&headers);
    validate_password(&body.new_password)?;

    let (current_hash,): (String,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?")
        .bind(user.id)
        .fetch_one(&state.read_db)
        .await?;

    let ok = verify_password(
        Arc::clone(&state.password_hash_limit),
        body.current_password,
        current_hash,
    )
    .await?;
    if !ok {
        audit::record_denied(
            &state.write_db,
            AuditEntry {
                actor_user_id: Some(user.id),
                target_user_id: Some(user.id),
                project_id: None,
                action: "user.password_change",
                outcome: AuditOutcome::Denied,
                request_id: Some(&req_id),
                detail: Some(serde_json::json!({ "reason": "wrong_current_password" })),
            },
        )
        .await;
        return Err(AppError::Unauthorized);
    }

    // Hash BEFORE opening BEGIN IMMEDIATE so the write lock is never held during Argon2id.
    let new_hash = hash_password(Arc::clone(&state.password_hash_limit), body.new_password).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?")
        .bind(&new_hash)
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user.id),
            target_user_id: Some(user.id),
            project_id: None,
            action: "session.revoke",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "scope": "password_change" })),
        },
    )
    .await?;
    tx.commit().await?;

    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        clear_session_cookie(state.cookie_secure),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    Ok(resp)
}

pub async fn forgot_password(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ForgotPasswordPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;

    let req_id = request_id(&headers);
    let ip = client_ip(&headers, Some(peer), state.trust_proxy_headers);
    let email = canonical_email(&body.email).unwrap_or_default();

    state.settings.auth_limiter.check(&format!("ip:{ip}"))?;
    if !email.is_empty() {
        state
            .settings
            .auth_limiter
            .check(&format!("email:{email}"))?;
    }

    // Check global SMTP before any per-user lookup so availability doesn't leak account existence.
    if crate::notifier::resolve_global_smtp(&state.read_db)
        .await
        .is_none()
    {
        return Ok(no_store_json(
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({
                "error": "Password reset email is not configured. Ask an administrator to configure global SMTP."
            }))
            .into_response(),
        ));
    }

    if !email.is_empty() {
        let row: Option<(i64, String, String, i64)> =
            sqlx::query_as("SELECT id, email, username, is_active FROM users WHERE email = ?")
                .bind(&email)
                .fetch_optional(&state.read_db)
                .await?;

        if let Some((user_id, user_email, username, is_active)) = row {
            if is_active == 1 {
                let raw_token = generate_token()?;
                let token_hash = hash_token(&raw_token);
                let now = unix_now();
                let expires_at = now + PASSWORD_RESET_TTL_SECS;

                let mut tx = db::begin_immediate(&state.write_db).await?;
                sqlx::query("DELETE FROM password_reset_tokens WHERE user_id = ?")
                    .bind(user_id)
                    .execute(&mut *tx)
                    .await?;
                sqlx::query(
                    "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at)
                     VALUES (?, ?, ?, ?)",
                )
                .bind(user_id)
                .bind(&token_hash)
                .bind(expires_at)
                .bind(now)
                .execute(&mut *tx)
                .await?;
                audit::record(
                    &mut *tx,
                    AuditEntry {
                        actor_user_id: Some(user_id),
                        target_user_id: Some(user_id),
                        project_id: None,
                        action: "user.password_reset_request",
                        outcome: AuditOutcome::Allowed,
                        request_id: Some(&req_id),
                        detail: None,
                    },
                )
                .await?;
                tx.commit().await?;

                let origin = derive_public_origin(&headers, &state.allowed_origins);
                let reset_url = format!("{origin}/reset-password#{raw_token}");
                let read_db = state.read_db.clone();
                // Send off-request so SMTP latency cannot distinguish existing accounts.
                tokio::spawn(async move {
                    if let Err(err) = crate::notifier::send_password_reset_email(
                        &read_db,
                        &user_email,
                        &username,
                        &reset_url,
                        PASSWORD_RESET_TTL_MINUTES,
                    )
                    .await
                    {
                        tracing::warn!(error = %err, user_id, "failed to send password reset email");
                    }
                });
            }
        }
    }

    let mut resp = no_store_json(
        StatusCode::ACCEPTED,
        Json(serde_json::json!({
            "message": "If an active account matches that email, a password reset link has been sent."
        }))
        .into_response(),
    );
    resp.headers_mut().insert(
        header::REFERRER_POLICY,
        header::HeaderValue::from_static("no-referrer"),
    );
    Ok(resp)
}

pub async fn reset_password(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<ResetPasswordPayload>,
) -> Result<Response, AppError> {
    check_origin(&headers, &state.allowed_origins)?;

    let req_id = request_id(&headers);
    let ip = client_ip(&headers, Some(peer), state.trust_proxy_headers);
    state.settings.auth_limiter.check(&format!("ip:{ip}"))?;

    let token = body.token.trim();
    if token.is_empty() || token.len() > 256 {
        return Err(AppError::bad_request(
            "invalid or expired password reset link",
        ));
    }
    validate_password(&body.new_password)?;

    // Hash BEFORE opening BEGIN IMMEDIATE so the write lock is never held during Argon2id.
    let new_hash = hash_password(Arc::clone(&state.password_hash_limit), body.new_password).await?;
    let token_hash = hash_token(token);
    let now = unix_now();

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let row: Option<(i64, i64)> = sqlx::query_as(
        "SELECT prt.id, prt.user_id
         FROM password_reset_tokens prt
         JOIN users u ON u.id = prt.user_id
         WHERE prt.token_hash = ?
           AND prt.used_at IS NULL
           AND prt.expires_at > ?
           AND u.is_active = 1",
    )
    .bind(&token_hash)
    .bind(now)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((token_id, user_id)) = row else {
        drop(tx);
        return Err(AppError::bad_request(
            "invalid or expired password reset link",
        ));
    };

    sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?")
        .bind(&new_hash)
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?")
        .bind(now)
        .bind(token_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM password_reset_tokens WHERE user_id = ? AND id <> ?")
        .bind(user_id)
        .bind(token_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(user_id),
            target_user_id: Some(user_id),
            project_id: None,
            action: "user.password_reset",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        clear_session_cookie(state.cookie_secure),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    resp.headers_mut().insert(
        header::REFERRER_POLICY,
        header::HeaderValue::from_static("no-referrer"),
    );
    Ok(resp)
}

async fn fetch_memberships(
    read_pool: &sqlx::SqlitePool,
    user_id: i64,
) -> Result<Vec<MembershipView>, sqlx::Error> {
    let rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT pm.project_id, p.name, pm.role
         FROM project_members pm
         JOIN projects p ON p.id = pm.project_id
         WHERE pm.user_id = ?
         ORDER BY p.name COLLATE NOCASE ASC, p.id ASC",
    )
    .bind(user_id)
    .fetch_all(read_pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|(project_id, project_name, role)| MembershipView {
            project_id,
            project_name,
            role,
        })
        .collect())
}
