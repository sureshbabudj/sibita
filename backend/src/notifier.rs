use crate::models::TicketPriority;
use lettre::{
    message::{Mailbox, MultiPart, SinglePart},
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use reqwest::Url;
use serde_json::json;
use sqlx::SqlitePool;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tokio::sync::mpsc;

const DISCORD_CONTENT_LIMIT: usize = 2000;
const NOTIFY_QUEUE_CAPACITY: usize = 100;

#[derive(Debug, Clone)]
pub struct TicketNotification {
    pub project_id: i64,
    pub project: String,
    pub kind: String,
    pub status: String,
    pub priority: TicketPriority,
    pub name: String,
    pub email: String,
    pub title: String,
    pub description: String,
}

#[derive(Clone)]
pub struct Notifier {
    tx: Option<mpsc::Sender<TicketNotification>>,
    has_fallback_discord: bool,
    active: Arc<AtomicBool>,
}

impl Notifier {
    pub fn disabled() -> Self {
        Self {
            tx: None,
            has_fallback_discord: false,
            active: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Spawns a bounded background worker that drains remaining notifications on shutdown.
    pub fn spawn(
        webhook: Option<Url>,
        http: reqwest::Client,
        db: SqlitePool,
    ) -> (Self, Option<tokio::task::JoinHandle<()>>) {
        let has_fallback_discord = webhook.is_some();
        let active = Arc::new(AtomicBool::new(has_fallback_discord));
        let (tx, mut rx) = mpsc::channel::<TicketNotification>(NOTIFY_QUEUE_CAPACITY);
        let worker_db = db.clone();
        let worker_http = http.clone();
        let fallback_discord = webhook;
        let handle = tokio::spawn(async move {
            while let Some(item) = rx.recv().await {
                deliver_integrations(&worker_db, &worker_http, &item, fallback_discord.as_ref())
                    .await;
            }
        });

        (
            Self {
                tx: Some(tx),
                has_fallback_discord,
                active,
            },
            Some(handle),
        )
    }

    /// Recomputes whether any outbound integration is enabled (called on startup and integration writes).
    pub async fn refresh_active(&self, db: &SqlitePool) {
        if self.has_fallback_discord {
            self.active.store(true, Ordering::Release);
            return;
        }
        let exists = sqlx::query_as::<_, (i64,)>(
            "SELECT EXISTS(
                SELECT 1 FROM global_integrations WHERE enabled != 0
                UNION ALL
                SELECT 1 FROM project_integrations WHERE mode = 'override' AND enabled != 0
            )",
        )
        .fetch_one(db)
        .await;
        match exists {
            Ok((flag,)) => self.active.store(flag != 0, Ordering::Release),
            Err(err) => {
                tracing::warn!(error = %err, "failed to refresh integration active flag");
                self.active.store(true, Ordering::Release);
            }
        }
    }

    pub fn enqueue(&self, notification: TicketNotification) {
        let Some(tx) = &self.tx else {
            return;
        };
        if !self.active.load(Ordering::Acquire) {
            return;
        }
        if let Err(err) = tx.try_send(notification) {
            tracing::warn!(error = %err, "dropping discord notification; queue full or closed");
        }
    }
}

#[derive(Debug)]
struct IntegrationSetting {
    provider: String,
    config: serde_json::Value,
}

async fn effective_integrations(db: &SqlitePool, project_id: i64) -> Vec<IntegrationSetting> {
    let global_rows = sqlx::query_as::<_, (String, i64, String)>(
        "SELECT provider, enabled, config_json FROM global_integrations",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();
    let project_rows = sqlx::query_as::<_, (String, String, i64, String)>(
        "SELECT provider, mode, enabled, config_json
         FROM project_integrations WHERE project_id = ?",
    )
    .bind(project_id)
    .fetch_all(db)
    .await
    .unwrap_or_default();

    let mut settings = Vec::new();
    for provider in ["discord", "slack", "webhook", "email"] {
        let project = project_rows.iter().find(|row| row.0 == provider);
        let global = global_rows.iter().find(|row| row.0 == provider);

        let setting = match project {
            Some((_, mode, _, config_json)) if mode == "disabled" => None,
            Some((_, mode, enabled, config_json)) if mode == "override" => {
                (*enabled != 0).then(|| IntegrationSetting {
                    provider: provider.to_string(),
                    config: serde_json::from_str(config_json).unwrap_or_else(|_| json!({})),
                })
            }
            _ => global.and_then(|(_, enabled, config_json)| {
                (*enabled != 0).then(|| IntegrationSetting {
                    provider: provider.to_string(),
                    config: serde_json::from_str(config_json).unwrap_or_else(|_| json!({})),
                })
            }),
        };
        if let Some(setting) = setting {
            settings.push(setting);
        }
    }
    settings
}

pub async fn test_integration_delivery(
    http: &reqwest::Client,
    provider: &str,
    config: &serde_json::Value,
    item: &TicketNotification,
) -> Result<(), String> {
    deliver_one(http, provider, config, item).await
}

async fn deliver_integrations(
    db: &SqlitePool,
    http: &reqwest::Client,
    item: &TicketNotification,
    fallback_discord: Option<&Url>,
) {
    let mut providers = effective_integrations(db, item.project_id).await;

    if let Some(webhook) = fallback_discord {
        let project_row = sqlx::query_as::<_, (i64,)>(
            "SELECT 1 FROM project_integrations
             WHERE project_id = ? AND provider = 'discord'",
        )
        .bind(item.project_id)
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
        let global_row = sqlx::query_as::<_, (i64,)>(
            "SELECT 1 FROM global_integrations WHERE provider = 'discord'",
        )
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
        let discord_configured = providers
            .iter()
            .any(|setting| setting.provider == "discord");
        if project_row.is_none() && global_row.is_none() && !discord_configured {
            providers.push(IntegrationSetting {
                provider: "discord".to_string(),
                config: json!({ "webhook_url": webhook.as_str() }),
            });
        }
    }

    for setting in providers {
        if let Err(error) = deliver_one(http, &setting.provider, &setting.config, item).await {
            tracing::warn!(
                provider = %setting.provider,
                error = %error,
                "integration notification failed"
            );
        }
    }
}

async fn deliver_one(
    http: &reqwest::Client,
    provider: &str,
    config: &serde_json::Value,
    item: &TicketNotification,
) -> Result<(), String> {
    match provider {
        "discord" => {
            let url = config
                .get("webhook_url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Discord webhook URL is missing".to_string())?;
            let response = http
                .post(url)
                .json(&json!({
                    "content": format_discord_message(item),
                    "allowed_mentions": { "parse": [] },
                }))
                .send()
                .await
                .map_err(|error| error.to_string())?;
            if !response.status().is_success() {
                return Err(format!("Discord returned {}", response.status()));
            }
        }
        "slack" => {
            let url = config
                .get("webhook_url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Slack webhook URL is missing".to_string())?;
            let response = http
                .post(url)
                .json(&json!({
                    "text": format_discord_message(item),
                }))
                .send()
                .await
                .map_err(|error| error.to_string())?;
            if !response.status().is_success() {
                return Err(format!("Slack returned {}", response.status()));
            }
        }
        "webhook" => {
            let url = config
                .get("webhook_url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Webhook URL is missing".to_string())?;
            let response = http
                .post(url)
                .json(&json!({
                    "event": "ticket.created",
                    "project": {
                        "id": item.project_id,
                        "name": item.project,
                    },
                    "ticket": {
                        "kind": item.kind,
                        "status": item.status,
                        "priority": item.priority.as_str(),
                        "name": item.name,
                        "email": item.email,
                        "title": item.title,
                        "description": item.description,
                    },
                }))
                .send()
                .await
                .map_err(|error| error.to_string())?;
            if !response.status().is_success() {
                return Err(format!("Webhook returned {}", response.status()));
            }
        }
        "email" => deliver_email(config, item).await?,
        _ => return Err("Unknown integration provider".to_string()),
    }
    Ok(())
}

async fn deliver_email(
    config: &serde_json::Value,
    item: &TicketNotification,
) -> Result<(), String> {
    let host = config
        .get("smtp_host")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "SMTP host is missing".to_string())?;
    let port = config
        .get("smtp_port")
        .and_then(|value| value.as_u64())
        .unwrap_or(465) as u16;
    let username = config
        .get("smtp_username")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    let password = config
        .get("smtp_password")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    let from = config
        .get("from_email")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "From email is missing".to_string())?;
    let recipients = config
        .get("recipients")
        .and_then(|value| value.as_array())
        .ok_or_else(|| "Email recipients are missing".to_string())?;
    let recipient_strings: Vec<&str> = recipients
        .iter()
        .filter_map(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .collect();
    if recipient_strings.is_empty() {
        return Err("Email recipients are missing".to_string());
    }

    let from_mailbox: Mailbox = from
        .parse()
        .map_err(|error| format!("Invalid from email: {error}"))?;
    let mut email_builder = Message::builder()
        .from(from_mailbox)
        .subject(format!("[{}] {}", item.project, item.title));
    for recipient in &recipient_strings {
        let mailbox: Mailbox = recipient
            .parse()
            .map_err(|error| format!("Invalid recipient email: {error}"))?;
        email_builder = email_builder.to(mailbox);
    }
    let email = email_builder
        .multipart(
            MultiPart::alternative().singlepart(SinglePart::plain(
                format_discord_message(item)
                    .replace("**", "")
                    .replace('`', ""),
            )),
        )
        .map_err(|error| error.to_string())?;

    let mut transport_builder = AsyncSmtpTransport::<Tokio1Executor>::relay(host)
        .map_err(|error| error.to_string())?
        .port(port);
    if !username.is_empty() {
        transport_builder = transport_builder
            .credentials(Credentials::new(username.to_string(), password.to_string()));
    }
    transport_builder
        .build()
        .send(email)
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn format_discord_message(n: &TicketNotification) -> String {
    let body = if n.description.trim().is_empty() {
        String::new()
    } else {
        format!("\n{}", n.description)
    };
    let content = format!(
        "**[{}]** `{}` ({} / {})\n**From:** {} ({})\n**{}**{}",
        n.project,
        n.kind,
        n.status,
        n.priority.as_str(),
        if n.name.is_empty() {
            "Anonymous"
        } else {
            &n.name
        },
        if n.email.is_empty() {
            "No email"
        } else {
            &n.email
        },
        n.title,
        body
    );
    if content.chars().count() <= DISCORD_CONTENT_LIMIT {
        return content;
    }
    let mut truncated: String = content.chars().take(DISCORD_CONTENT_LIMIT - 1).collect();
    truncated.push('…');
    truncated
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discord_message_truncates_utf8_safely() {
        let n = TicketNotification {
            project_id: 1,
            project: "FitTrack".into(),
            kind: "bug".into(),
            status: "New".into(),
            priority: TicketPriority::Normal,
            name: "Ada".into(),
            email: "ada@example.com".into(),
            title: "Long description".into(),
            description: "é".repeat(2500),
        };
        let out = format_discord_message(&n);
        assert_eq!(out.chars().count(), DISCORD_CONTENT_LIMIT);
        assert!(out.ends_with('…'));
    }
}
