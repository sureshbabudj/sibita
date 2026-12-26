use reqwest::Url;
use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub discord_webhook: Option<Url>,
    pub admin_secret: String,
    pub app_ingest_key: String,
    pub retention_days: Option<u32>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = env::var("DATABASE_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "sqlite:tickets.db?mode=rwc".into());

        let admin_secret = required_secret("ADMIN_SECRET")?;
        let app_ingest_key = required_secret("APP_INGEST_KEY")?;
        let discord_webhook = optional_webhook_url()?;
        let retention_days = optional_retention_days()?;

        Ok(Self {
            database_url,
            discord_webhook,
            admin_secret,
            app_ingest_key,
            retention_days,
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

fn optional_retention_days() -> Result<Option<u32>, String> {
    let raw = match env::var("TICKET_RETENTION_DAYS") {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "0" {
        return Ok(None);
    }
    let days = trimmed
        .parse::<u32>()
        .map_err(|e| format!("Invalid TICKET_RETENTION_DAYS: {e}"))?;
    Ok(Some(days))
}
