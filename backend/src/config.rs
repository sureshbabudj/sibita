use reqwest::Url;
use std::env;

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
        let allowed_origins = env::var("ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty())
            .collect();

        Ok(Self {
            database_url,
            discord_webhook,
            app_ingest_key,
            retention_days,
            audit_retention_days,
            cookie_secure,
            allowed_origins,
            trust_proxy_headers,
        })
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
