use crate::error::AppError;
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Algorithm, Argon2, Params, Version,
};
use axum::http::{header, HeaderMap, HeaderValue};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::Semaphore;

pub const SESSION_COOKIE_NAME: &str = "sibita_session";
pub const SESSION_TTL_SECS: i64 = 7 * 24 * 60 * 60;
pub const INVITE_TTL_SECS: i64 = 7 * 24 * 60 * 60;

// OWASP minimum Argon2id params (~19 MiB RAM, 2 iterations, 1 lane).
pub const ARGON2_M_COST_KIB: u32 = 19 * 1024;
pub const ARGON2_T_COST: u32 = 2;
pub const ARGON2_P_COST: u32 = 1;

const LOGIN_LIMIT_MAX_ENTRIES: usize = 2048;
const LOGIN_LIMIT_WINDOW: Duration = Duration::from_secs(60);
const LOGIN_LIMIT_MAX_PER_KEY: u32 = 10;

pub fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Viewer,
    Editor,
    Owner,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Viewer => "viewer",
            Self::Editor => "editor",
            Self::Owner => "owner",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "viewer" => Some(Self::Viewer),
            "editor" => Some(Self::Editor),
            "owner" => Some(Self::Owner),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: i64,
    pub email: String,
    pub username: String,
    pub is_superadmin: bool,
    pub token_hash: String,
}

pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff = a.len() ^ b.len();
    for i in 0..a.len().max(b.len()) {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

pub fn check_secret(
    headers: &HeaderMap,
    header_name: &str,
    expected: &str,
) -> Result<(), AppError> {
    let valid = headers
        .get(header_name)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| ct_eq(v.as_bytes(), expected.as_bytes()));
    if valid {
        Ok(())
    } else {
        Err(AppError::Unauthorized)
    }
}

/// Validates and canonicalizes an ASCII email address (lowercase trimmed).
pub fn canonical_email(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 150 || !trimmed.is_ascii() {
        return Err(AppError::bad_request("email must be a valid ASCII address"));
    }
    let lower = trimmed.to_ascii_lowercase();
    let Some((local, domain)) = lower.split_once('@') else {
        return Err(AppError::bad_request("email must contain '@'"));
    };
    if local.is_empty() || domain.is_empty() || domain.contains('@') || !domain.contains('.') {
        return Err(AppError::bad_request("email must be a valid ASCII address"));
    }
    if lower.chars().any(|c| c.is_ascii_whitespace()) {
        return Err(AppError::bad_request("email must not contain spaces"));
    }
    Ok(lower)
}

/// Validates an ASCII-only display username so SQLite `COLLATE NOCASE` is exact.
pub fn clean_username(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 32 {
        return Err(AppError::bad_request(
            "username must be between 1 and 32 characters",
        ));
    }
    if !trimmed.is_ascii()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
    {
        return Err(AppError::bad_request(
            "username must contain only ASCII letters, numbers, '_', '-', or '.'",
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_password(raw: &str) -> Result<(), AppError> {
    let len = raw.chars().count();
    if !(8..=256).contains(&len) {
        return Err(AppError::bad_request(
            "password must be between 8 and 256 characters",
        ));
    }
    Ok(())
}

/// Generates a 32-byte CSPRNG opaque token encoded as URL-safe base64 without padding.
pub fn generate_token() -> Result<String, AppError> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|err| {
        tracing::error!(error = %err, "CSPRNG failure");
        AppError::ServiceUnavailable
    })?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

/// Generates a short random correlation ID for audit events.
pub fn request_id(headers: &HeaderMap) -> String {
    if let Some(id) = headers.get("x-request-id").and_then(|v| v.to_str().ok()) {
        let trimmed = id.trim();
        if !trimmed.is_empty() && trimmed.len() <= 64 && trimmed.is_ascii() {
            return trimmed.to_string();
        }
    }
    let mut bytes = [0u8; 8];
    let _ = getrandom::getrandom(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn hash_token(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

fn argon2_instance() -> Argon2<'static> {
    let params = Params::new(ARGON2_M_COST_KIB, ARGON2_T_COST, ARGON2_P_COST, None)
        .expect("valid argon2 params");
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
}

/// Precomputed dummy hash with the exact same Argon2id parameters for uniform unknown-email timing.
pub fn compute_dummy_hash() -> String {
    let mut salt_bytes = [0u8; 16];
    let _ = getrandom::getrandom(&mut salt_bytes);
    let salt = SaltString::encode_b64(&salt_bytes).expect("valid salt");
    argon2_instance()
        .hash_password(b"dummy-timing-equalizer-password", &salt)
        .expect("dummy hash")
        .to_string()
}

/// Hashes a password on `spawn_blocking`, moving `OwnedSemaphorePermit` into the blocking task
/// so client disconnect cannot release the permit while Argon2id is still using memory.
pub async fn hash_password(
    semaphore: Arc<Semaphore>,
    password: String,
) -> Result<String, AppError> {
    let permit = semaphore
        .try_acquire_owned()
        .map_err(|_| AppError::ServiceUnavailable)?;

    tokio::task::spawn_blocking(move || {
        let _guard = permit;
        let mut salt_bytes = [0u8; 16];
        getrandom::getrandom(&mut salt_bytes).map_err(|_| AppError::ServiceUnavailable)?;
        let salt = SaltString::encode_b64(&salt_bytes).map_err(|_| AppError::ServiceUnavailable)?;
        argon2_instance()
            .hash_password(password.as_bytes(), &salt)
            .map(|h| h.to_string())
            .map_err(|_| AppError::ServiceUnavailable)
    })
    .await
    .map_err(|_| AppError::ServiceUnavailable)?
}

/// Verifies a password on `spawn_blocking`, moving `OwnedSemaphorePermit` into the blocking task.
pub async fn verify_password(
    semaphore: Arc<Semaphore>,
    password: String,
    phc_hash: String,
) -> Result<bool, AppError> {
    let permit = semaphore
        .try_acquire_owned()
        .map_err(|_| AppError::ServiceUnavailable)?;

    tokio::task::spawn_blocking(move || {
        let _guard = permit;
        let Ok(parsed) = PasswordHash::new(&phc_hash) else {
            return Ok(false);
        };
        Ok(argon2_instance()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok())
    })
    .await
    .map_err(|_| AppError::ServiceUnavailable)?
}

pub fn extract_session_token(headers: &HeaderMap) -> Option<String> {
    for val in headers.get_all(header::COOKIE) {
        let Ok(cookie_str) = val.to_str() else {
            continue;
        };
        for part in cookie_str.split(';') {
            let trimmed = part.trim();
            if let Some((name, value)) = trimmed.split_once('=') {
                if name == SESSION_COOKIE_NAME && !value.is_empty() {
                    return Some(value.to_string());
                }
            }
        }
    }
    None
}

pub fn build_session_cookie(token: &str, secure: bool) -> HeaderValue {
    let secure_attr = if secure { "; Secure" } else { "" };
    let val = format!(
        "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SECS}{secure_attr}"
    );
    HeaderValue::from_str(&val).expect("valid cookie header")
}

pub fn clear_session_cookie(secure: bool) -> HeaderValue {
    let secure_attr = if secure { "; Secure" } else { "" };
    let val =
        format!("{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure_attr}");
    HeaderValue::from_str(&val).expect("valid clear cookie header")
}

/// Exact-Origin CSRF check for all cookie-authenticated mutations (incl. login and `/invite`).
pub fn check_origin(headers: &HeaderMap, allowed_origins: &[String]) -> Result<(), AppError> {
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().trim_end_matches('/'))
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Forbidden("missing Origin header".into()))?;

    if !allowed_origins.is_empty() {
        if allowed_origins.iter().any(|allowed| allowed == origin) {
            return Ok(());
        }
        return Err(AppError::Forbidden("invalid Origin".into()));
    }

    // When ALLOWED_ORIGINS is not explicitly configured, require exact same host as `Host`.
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Forbidden("missing Host header".into()))?;

    let origin_host = origin
        .strip_prefix("https://")
        .or_else(|| origin.strip_prefix("http://"))
        .ok_or_else(|| AppError::Forbidden("invalid Origin scheme".into()))?;

    if origin_host == host {
        Ok(())
    } else {
        Err(AppError::Forbidden("cross-origin request denied".into()))
    }
}

/// Validates session cookie on the read-only pool and ensures the user is active.
pub async fn require_auth(
    read_pool: &SqlitePool,
    headers: &HeaderMap,
) -> Result<AuthUser, AppError> {
    let raw_token = extract_session_token(headers).ok_or(AppError::Unauthorized)?;
    let token_hash = hash_token(&raw_token);
    let now = unix_now();

    let row: Option<(i64, String, String, i64, i64)> = sqlx::query_as(
        "SELECT u.id, u.email, u.username, u.is_active, u.is_superadmin
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .bind(&token_hash)
    .bind(now)
    .fetch_optional(read_pool)
    .await?;

    let Some((id, email, username, is_active, is_superadmin)) = row else {
        return Err(AppError::Unauthorized);
    };
    if is_active != 1 {
        return Err(AppError::Unauthorized);
    }

    Ok(AuthUser {
        id,
        email,
        username,
        is_superadmin: is_superadmin == 1,
        token_hash,
    })
}

pub fn require_superadmin(user: &AuthUser) -> Result<(), AppError> {
    if user.is_superadmin {
        Ok(())
    } else {
        Err(AppError::Forbidden("superadmin access required".into()))
    }
}

pub async fn require_project_role(
    read_pool: &SqlitePool,
    user: &AuthUser,
    project_id: i64,
    min_role: Role,
) -> Result<(), AppError> {
    if user.is_superadmin {
        return Ok(());
    }
    require_project_member_role(read_pool, user, project_id, min_role).await
}

/// Checks explicit `project_members` membership with no superadmin bypass.
pub async fn require_project_member_role(
    read_pool: &SqlitePool,
    user: &AuthUser,
    project_id: i64,
    min_role: Role,
) -> Result<(), AppError> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?")
            .bind(project_id)
            .bind(user.id)
            .fetch_optional(read_pool)
            .await?;

    let Some((role_str,)) = row else {
        return Err(AppError::Forbidden("project access required".into()));
    };
    let Some(role) = Role::parse(&role_str) else {
        return Err(AppError::Forbidden("invalid project role".into()));
    };
    if role >= min_role {
        Ok(())
    } else {
        Err(AppError::Forbidden("insufficient project role".into()))
    }
}

/// Resolves client IP respecting `TRUST_PROXY_HEADERS`.
pub fn client_ip(headers: &HeaderMap, peer: Option<SocketAddr>, trust_proxy: bool) -> String {
    if trust_proxy {
        if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
            if let Some(first) = xff.split(',').next() {
                let ip = first.trim();
                if !ip.is_empty() && ip.len() <= 64 {
                    return ip.to_string();
                }
            }
        }
    }
    peer.map(|addr| addr.ip().to_string())
        .unwrap_or_else(|| "unknown".into())
}

/// Bounded TTL rate limiter keyed by attacker-controlled strings (IP, email, invite attempts).
#[derive(Clone, Default)]
pub struct BoundedLimiter {
    entries: Arc<Mutex<HashMap<String, (u32, Instant)>>>,
}

impl BoundedLimiter {
    pub fn check_and_record(&self, key: &str) -> Result<(), AppError> {
        let now = Instant::now();
        let mut map = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if map.len() >= LOGIN_LIMIT_MAX_ENTRIES {
            map.retain(|_, (_, exp)| *exp > now);
            if map.len() >= LOGIN_LIMIT_MAX_ENTRIES {
                return Err(AppError::RateLimited);
            }
        }

        let entry = map
            .entry(key.to_string())
            .or_insert((0, now + LOGIN_LIMIT_WINDOW));
        if entry.1 <= now {
            *entry = (0, now + LOGIN_LIMIT_WINDOW);
        }
        if entry.0 >= LOGIN_LIMIT_MAX_PER_KEY {
            return Err(AppError::RateLimited);
        }
        entry.0 += 1;
        Ok(())
    }

    pub fn prune(&self) {
        let now = Instant::now();
        let mut map = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        map.retain(|_, (_, exp)| *exp > now);
        map.shrink_to_fit();
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn ct_eq_checks_equality_and_length() {
        assert!(ct_eq(b"secret", b"secret"));
        assert!(ct_eq(b"", b""));
        assert!(!ct_eq(b"secret", b"secrex"));
        assert!(!ct_eq(b"secret", b"secret2"));
        assert!(!ct_eq(b"short", b"longer"));
    }

    #[test]
    fn email_and_username_enforce_ascii_rules() {
        assert_eq!(
            canonical_email("  Ada@Example.COM ").unwrap(),
            "ada@example.com"
        );
        assert!(canonical_email("ädä@example.com").is_err());
        assert!(canonical_email("not-an-email").is_err());
        assert_eq!(clean_username("Ada_01").unwrap(), "Ada_01");
        assert!(clean_username("ädä").is_err());
        assert!(clean_username("bad name").is_err());
    }
}
