use reqwest::Url;
use std::env;

#[derive(Clone)]
pub struct BootstrapAdmin {
    pub email: String,
    pub username: String,
    pub password: String,
}

impl std::fmt::Debug for BootstrapAdmin {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BootstrapAdmin")
            .field("email", &self.email)
            .field("username", &self.username)
            .field("password", &"<redacted>")
            .finish()
    }
}

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub discord_webhook: Option<Url>,
    pub app_ingest_key: String,
    pub retention_days: Option<u32>,
    pub audit_retention_days: Option<u32>,
    pub cookie_secure: bool,
    pub allowed_origins: Vec<String>,
    pub trust_proxy_headers: bool,
    pub ingest_rate_period_seconds: u64,
    pub ingest_rate_burst_size: u32,
    pub bootstrap_admin: Option<BootstrapAdmin>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = env::var("DATABASE_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "sqlite:tickets.db?mode=rwc".into());

        let app_ingest_key = required_secret("APP_INGEST_KEY")?;
        let discord_webhook = optional_webhook_url()?;
        let retention_days = optional_days("TICKET_RETENTION_DAYS", None)?;
        let audit_retention_days = optional_days("AUDIT_RETENTION_DAYS", Some(90))?;
        let cookie_secure = env_bool("COOKIE_SECURE", true);
        let trust_proxy_headers = env_bool("TRUST_PROXY_HEADERS", false);
        let ingest_rate_period_seconds =
            optional_u64("INGEST_RATE_LIMIT_PERIOD_SECONDS", 6).unwrap_or(6);
        let ingest_rate_burst_size = optional_u32("INGEST_RATE_LIMIT_BURST_SIZE", 10).unwrap_or(10);
        let allowed_origins = env::var("ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let bootstrap_admin = optional_bootstrap_admin()?;

        Ok(Self {
            database_url,
            discord_webhook,
            app_ingest_key,
            retention_days,
            audit_retention_days,
            cookie_secure,
            allowed_origins,
            trust_proxy_headers,
            ingest_rate_period_seconds,
            ingest_rate_burst_size,
            bootstrap_admin,
        })
    }
}

fn optional_bootstrap_admin() -> Result<Option<BootstrapAdmin>, String> {
    let read = |name: &str| {
        env::var(name)
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let email = read("BOOTSTRAP_ADMIN_EMAIL");
    let username = read("BOOTSTRAP_ADMIN_USERNAME");
    let password = read("BOOTSTRAP_ADMIN_PASSWORD");

    match (email, username, password) {
        (None, None, None) => Ok(None),
        (Some(email), Some(username), Some(password)) => Ok(Some(BootstrapAdmin {
            email,
            username,
            password,
        })),
        _ => Err(
            "BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_USERNAME, and BOOTSTRAP_ADMIN_PASSWORD must all be set together"
                .into(),
        ),
    }
}

fn required_secret(name: &str) -> Result<String, String> {
    let val = env::var(name).map_err(|_| format!("{name} must be set"))?;
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Err(format!("{name} must not be empty"));
    }
    Ok(trimmed.to_string())
}

fn env_bool(name: &str, default: bool) -> bool {
    match env::var(name).ok().as_deref().map(|s| s.trim()) {
        Some("1" | "true" | "TRUE" | "yes") => true,
        Some("0" | "false" | "FALSE" | "no") => false,
        _ => default,
    }
}

fn optional_webhook_url() -> Result<Option<Url>, String> {
    let raw = env::var("DISCORD_WEBHOOK_URL").unwrap_or_default();
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let url = Url::parse(trimmed).map_err(|e| format!("Invalid DISCORD_WEBHOOK_URL: {e}"))?;
    if url.scheme() != "https" || url.host_str().is_none() {
        return Err("DISCORD_WEBHOOK_URL must be a valid https:// URL".into());
    }
    Ok(Some(url))
}

fn optional_days(name: &str, default: Option<u32>) -> Result<Option<u32>, String> {
    let raw = match env::var(name) {
        Ok(v) => v,
        Err(_) => return Ok(default),
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(default);
    }
    if trimmed == "0" {
        return Ok(None);
    }
    let days = trimmed
        .parse::<u32>()
        .map_err(|e| format!("Invalid {name}: {e}"))?;
    Ok(Some(days))
}

fn optional_u64(name: &str, default: u64) -> Result<u64, String> {
    match env::var(name) {
        Ok(value) => {
            let parsed = value
                .trim()
                .parse::<u64>()
                .map_err(|error| format!("Invalid {name}: {error}"))?;
            if parsed == 0 {
                return Err(format!("{name} must be greater than 0"));
            }
            Ok(parsed)
        }
        Err(_) => Ok(default),
    }
}

fn optional_u32(name: &str, default: u32) -> Result<u32, String> {
    match env::var(name) {
        Ok(value) => {
            let parsed = value
                .trim()
                .parse::<u32>()
                .map_err(|error| format!("Invalid {name}: {error}"))?;
            if parsed == 0 {
                return Err(format!("{name} must be greater than 0"));
            }
            Ok(parsed)
        }
        Err(_) => Ok(default),
    }
}
