use crate::models::TicketPriority;
use lettre::{
    message::{Mailbox, MultiPart, SinglePart},
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use reqwest::Url;
use serde_json::json;
use sqlx::SqlitePool;
use std::collections::HashSet;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tokio::sync::mpsc;

const DISCORD_CONTENT_LIMIT: usize = 2000;
const NOTIFY_QUEUE_CAPACITY: usize = 100;
const DEFAULT_BRAND_COLOR: &str = "#3525CD";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotificationEvent {
    Created,
    Assigned,
    StatusChanged,
    Commented,
    Deleted,
    Test,
}

#[derive(Debug, Clone)]
pub struct TicketNotification {
    pub event: NotificationEvent,
    pub project_id: i64,
    pub project: String,
    pub kind: String,
    pub status: String,
    pub status_key: String,
    pub old_status: Option<String>,
    pub priority: TicketPriority,
    pub name: String,
    pub email: String,
    pub title: String,
    pub description: String,
    pub assignee_id: Option<i64>,
    pub assignee_username: Option<String>,
    pub actor_user_id: Option<i64>,
    pub comment_author: Option<String>,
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
            "SELECT EXISTS(SELECT 1 FROM project_integrations WHERE enabled != 0)",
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

const PROJECT_EMAIL_KEYS: [&str; 9] = [
    "notify_on_assign",
    "notify_on_comment",
    "notify_on_mention",
    "status_rules",
    "brand_name",
    "brand_color",
    "logo_url",
    "intro_text",
    "footer_text",
];

const GLOBAL_EMAIL_KEYS: [&str; 6] = [
    "smtp_host",
    "smtp_port",
    "tls_mode",
    "smtp_username",
    "smtp_password",
    "from_email",
];

pub fn merge_provider_inherit(
    provider: &str,
    global: &serde_json::Value,
    project: &serde_json::Value,
) -> serde_json::Value {
    let mut merged = serde_json::Map::new();
    if provider == "email" {
        if let Some(g) = global.as_object() {
            for key in GLOBAL_EMAIL_KEYS {
                if let Some(val) = g.get(key) {
                    merged.insert(key.to_string(), val.clone());
                }
            }
        }
        if let Some(p) = project.as_object() {
            for key in PROJECT_EMAIL_KEYS {
                if let Some(val) = p.get(key) {
                    merged.insert(key.to_string(), val.clone());
                }
            }
        }
    } else {
        if let Some(g) = global.as_object() {
            if let Some(url) = g.get("webhook_url") {
                merged.insert("webhook_url".to_string(), url.clone());
            }
        }
        if let Some(p) = project.as_object() {
            if let Some(keys) = p.get("notify_status_keys") {
                merged.insert("notify_status_keys".to_string(), keys.clone());
            }
        }
    }
    serde_json::Value::Object(merged)
}

pub fn pick_provider_project_fields(
    provider: &str,
    config: &serde_json::Value,
) -> serde_json::Value {
    let mut kept = serde_json::Map::new();
    if let Some(obj) = config.as_object() {
        if provider == "email" {
            for key in PROJECT_EMAIL_KEYS {
                if let Some(val) = obj.get(key) {
                    kept.insert(key.to_string(), val.clone());
                }
            }
        } else if let Some(keys) = obj.get("notify_status_keys") {
            kept.insert("notify_status_keys".to_string(), keys.clone());
        }
    }
    serde_json::Value::Object(kept)
}

pub fn provider_configured(provider: &str, config: &serde_json::Value) -> bool {
    let key = if provider == "email" {
        "smtp_host"
    } else {
        "webhook_url"
    };
    config
        .get(key)
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.trim().is_empty())
}

async fn effective_integrations(db: &SqlitePool, project_id: i64) -> Vec<IntegrationSetting> {
    let global_rows = sqlx::query_as::<_, (String, String)>(
        "SELECT provider, config_json FROM global_integrations",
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
            Some((_, mode, enabled, config_json)) if *enabled != 0 && mode != "disabled" => {
                let p: serde_json::Value =
                    serde_json::from_str(config_json).unwrap_or_else(|_| json!({}));
                let merged = if mode == "override" {
                    p
                } else {
                    let g: serde_json::Value = global
                        .and_then(|(_, global_json)| serde_json::from_str(global_json).ok())
                        .unwrap_or_else(|| json!({}));
                    merge_provider_inherit(provider, &g, &p)
                };
                provider_configured(provider, &merged).then(|| IntegrationSetting {
                    provider: provider.to_string(),
                    config: merged,
                })
            }
            _ => None,
        };
        if let Some(setting) = setting {
            settings.push(setting);
        }
    }
    settings
}

pub async fn test_integration_delivery(
    db: &SqlitePool,
    http: &reqwest::Client,
    provider: &str,
    config: &serde_json::Value,
    item: &TicketNotification,
) -> Result<(), String> {
    deliver_one(db, http, provider, config, item).await
}

fn should_deliver_webhook(config: &serde_json::Value, item: &TicketNotification) -> bool {
    match item.event {
        NotificationEvent::Created
        | NotificationEvent::StatusChanged
        | NotificationEvent::Deleted => {
            let Some(keys) = config.get("notify_status_keys").and_then(|v| v.as_array()) else {
                return false;
            };
            let target = item.status_key.trim().to_ascii_lowercase();
            !target.is_empty()
                && keys.iter().any(|v| {
                    v.as_str()
                        .is_some_and(|k| k.trim().eq_ignore_ascii_case(&target))
                })
        }
        NotificationEvent::Test => true,
        NotificationEvent::Assigned | NotificationEvent::Commented => false,
    }
}

fn webhook_event_name(event: NotificationEvent) -> &'static str {
    match event {
        NotificationEvent::Created => "ticket.created",
        NotificationEvent::StatusChanged => "ticket.status_changed",
        NotificationEvent::Deleted => "ticket.deleted",
        NotificationEvent::Assigned => "ticket.assigned",
        NotificationEvent::Commented => "ticket.commented",
        NotificationEvent::Test => "ticket.test",
    }
}

fn format_webhook_message(n: &TicketNotification) -> String {
    let base = format_discord_message(n);
    let prefix = match n.event {
        NotificationEvent::StatusChanged => {
            let transition = match &n.old_status {
                Some(old) => format!("{old} -> {}", n.status),
                None => n.status.clone(),
            };
            Some(format!("Status changed: {transition}"))
        }
        NotificationEvent::Deleted => Some("Issue deleted".to_string()),
        _ => None,
    };
    let Some(prefix) = prefix else {
        return base;
    };
    let content = format!("{prefix}\n{base}");
    if content.chars().count() <= DISCORD_CONTENT_LIMIT {
        return content;
    }
    let mut truncated: String = content.chars().take(DISCORD_CONTENT_LIMIT - 1).collect();
    truncated.push('…');
    truncated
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
        if setting.provider != "email" && !should_deliver_webhook(&setting.config, item) {
            continue;
        }
        if let Err(error) = deliver_one(db, http, &setting.provider, &setting.config, item).await {
            tracing::warn!(
                provider = %setting.provider,
                error = %error,
                "integration notification failed"
            );
        }
    }
}

async fn deliver_one(
    db: &SqlitePool,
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
                    "content": format_webhook_message(item),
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
                    "text": format_webhook_message(item),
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
                    "event": webhook_event_name(item.event),
                    "project": {
                        "id": item.project_id,
                        "name": item.project,
                    },
                    "ticket": {
                        "kind": item.kind,
                        "status": item.status,
                        "status_key": item.status_key,
                        "old_status": item.old_status,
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
        "email" => deliver_email(db, config, item).await?,
        _ => return Err("Unknown integration provider".to_string()),
    }
    Ok(())
}

fn is_local_smtp_host(host: &str) -> bool {
    matches!(
        host.trim().to_ascii_lowercase().as_str(),
        "localhost" | "127.0.0.1" | "::1" | "[::1]" | "host.docker.internal"
    )
}

fn default_smtp_port(tls_mode: &str) -> u16 {
    match tls_mode {
        "starttls" => 587,
        "none" => 1025,
        _ => 465,
    }
}

fn escape_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn sanitize_hex_color(raw: Option<&str>) -> &str {
    let Some(trimmed) = raw.map(str::trim) else {
        return DEFAULT_BRAND_COLOR;
    };
    if trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        trimmed
    } else {
        DEFAULT_BRAND_COLOR
    }
}

fn sanitize_logo_url(raw: Option<&str>) -> Option<&str> {
    let trimmed = raw.map(str::trim).filter(|s| !s.is_empty())?;
    let parsed = Url::parse(trimmed).ok()?;
    if matches!(parsed.scheme(), "http" | "https") && parsed.host_str().is_some() {
        Some(trimmed)
    } else {
        None
    }
}

fn config_bool(config: &serde_json::Value, key: &str, default: bool) -> bool {
    config
        .get(key)
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

fn push_unique(target: &mut Vec<String>, seen: &mut HashSet<String>, email: &str) {
    let trimmed = email.trim();
    if trimmed.is_empty() {
        return;
    }
    let key = trimmed.to_ascii_lowercase();
    if seen.insert(key) {
        target.push(trimmed.to_string());
    }
}

async fn resolve_member_emails(
    db: &SqlitePool,
    project_id: i64,
    user_ids: &[i64],
) -> Result<Vec<String>, String> {
    let mut unique_ids = Vec::new();
    let mut seen_ids = HashSet::new();
    for &id in user_ids {
        if seen_ids.insert(id) {
            unique_ids.push(id);
        }
    }
    if unique_ids.is_empty() {
        return Ok(Vec::new());
    }

    let mut qb = sqlx::QueryBuilder::new(
        "SELECT u.email
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ",
    );
    qb.push_bind(project_id);
    qb.push(" AND u.is_active = 1 AND u.id IN (");
    let mut sep = qb.separated(", ");
    for id in unique_ids {
        sep.push_bind(id);
    }
    sep.push_unseparated(")");
    let rows: Vec<(String,)> = qb
        .build_query_as()
        .fetch_all(db)
        .await
        .map_err(|e| format!("Failed to resolve recipient users: {e}"))?;

    let mut emails = Vec::new();
    let mut seen = HashSet::new();
    for (addr,) in rows {
        push_unique(&mut emails, &mut seen, &addr);
    }
    Ok(emails)
}

fn read_user_ids(value: Option<&serde_json::Value>) -> Vec<i64> {
    value
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(|v| v.as_i64()).collect())
        .unwrap_or_default()
}

fn collect_status_rule_ids(config: &serde_json::Value, status_key: &str) -> Vec<i64> {
    let Some(rules) = config.get("status_rules").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let target_key = status_key.trim().to_ascii_lowercase();
    let mut ids = Vec::new();
    for rule in rules {
        let rule_key = rule
            .get("status_key")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .unwrap_or_default();
        if !rule_key.is_empty() && rule_key == target_key {
            ids.extend(read_user_ids(rule.get("recipient_user_ids")));
        }
    }
    ids
}

const MAX_MENTIONS_PER_COMMENT: usize = 20;

fn parse_mentions(body: &str) -> Vec<String> {
    let bytes = body.as_bytes();
    let mut i = 0;
    let mut in_inline_code = false;
    let mut in_fenced_code = false;
    let mut mentions = Vec::new();
    let mut seen = HashSet::new();

    while i < bytes.len() {
        if bytes[i..].starts_with(b"```") {
            in_fenced_code = !in_fenced_code;
            i += 3;
            continue;
        }
        if !in_fenced_code && bytes[i] == b'`' {
            in_inline_code = !in_inline_code;
            i += 1;
            continue;
        }
        if in_fenced_code || in_inline_code {
            i += 1;
            continue;
        }
        if bytes[i] == b'@' {
            let preceded_ok = i == 0 || {
                let prev = bytes[i - 1];
                !(prev.is_ascii_alphanumeric() || matches!(prev, b'_' | b'-' | b'.'))
            };
            if preceded_ok {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric()
                        || matches!(bytes[end], b'_' | b'-' | b'.'))
                {
                    end += 1;
                }
                let mut token_end = end;
                while token_end > start && bytes[token_end - 1] == b'.' {
                    token_end -= 1;
                }
                let len = token_end - start;
                if (1..=32).contains(&len) {
                    if let Ok(raw) = std::str::from_utf8(&bytes[start..token_end]) {
                        let lower = raw.to_ascii_lowercase();
                        if seen.insert(lower.clone()) {
                            mentions.push(lower);
                            if mentions.len() >= MAX_MENTIONS_PER_COMMENT {
                                break;
                            }
                        }
                    }
                }
                i = end;
                continue;
            }
        }
        i += 1;
    }

    mentions
}

async fn resolve_email_recipients(
    db: &SqlitePool,
    config: &serde_json::Value,
    item: &TicketNotification,
) -> Result<Vec<String>, String> {
    match item.event {
        NotificationEvent::Created | NotificationEvent::StatusChanged => {
            // Both issue creation (initial status) and status changes route via status_rules.
            let ids = collect_status_rule_ids(config, &item.status_key);
            resolve_member_emails(db, item.project_id, &ids).await
        }
        NotificationEvent::Deleted => {
            let ids = collect_status_rule_ids(config, "deleted");
            resolve_member_emails(db, item.project_id, &ids).await
        }
        NotificationEvent::Assigned => {
            if !config_bool(config, "notify_on_assign", true) {
                return Ok(Vec::new());
            }
            let Some(uid) = item.assignee_id else {
                return Ok(Vec::new());
            };
            let row: Option<(String,)> =
                sqlx::query_as("SELECT email FROM users WHERE id = ? AND is_active = 1")
                    .bind(uid)
                    .fetch_optional(db)
                    .await
                    .map_err(|e| format!("Failed to resolve assignee email: {e}"))?;
            Ok(row.into_iter().map(|(email,)| email).collect())
        }
        NotificationEvent::Commented => {
            let mut emails = Vec::new();
            let mut seen = HashSet::new();

            if config_bool(config, "notify_on_comment", true) {
                if let Some(aid) = item.assignee_id {
                    if Some(aid) != item.actor_user_id {
                        if let Some((addr,)) = sqlx::query_as::<_, (String,)>(
                            "SELECT email FROM users WHERE id = ? AND is_active = 1",
                        )
                        .bind(aid)
                        .fetch_optional(db)
                        .await
                        .map_err(|e| format!("Failed to resolve assignee email: {e}"))?
                        {
                            push_unique(&mut emails, &mut seen, &addr);
                        }
                    }
                }
            }

            if config_bool(config, "notify_on_mention", true) {
                let mentions = parse_mentions(&item.description);
                if !mentions.is_empty() {
                    let mut qb = sqlx::QueryBuilder::new(
                        "SELECT u.id, u.email
                         FROM project_members pm
                         JOIN users u ON u.id = pm.user_id
                         WHERE pm.project_id = ",
                    );
                    qb.push_bind(item.project_id);
                    qb.push(" AND u.is_active = 1 AND LOWER(u.username) IN (");
                    let mut sep = qb.separated(", ");
                    for m in mentions {
                        sep.push_bind(m);
                    }
                    sep.push_unseparated(")");
                    let rows: Vec<(i64, String)> = qb
                        .build_query_as()
                        .fetch_all(db)
                        .await
                        .map_err(|e| format!("Failed to resolve mentioned users: {e}"))?;
                    for (uid, addr) in rows {
                        if Some(uid) != item.actor_user_id {
                            push_unique(&mut emails, &mut seen, &addr);
                        }
                    }
                }
            }

            Ok(emails)
        }
        NotificationEvent::Test => {
            if let Some(rules) = config.get("status_rules").and_then(|v| v.as_array()) {
                let mut rule_ids = Vec::new();
                for rule in rules {
                    rule_ids.extend(read_user_ids(rule.get("recipient_user_ids")));
                }
                let rule_emails = resolve_member_emails(db, item.project_id, &rule_ids).await?;
                if !rule_emails.is_empty() {
                    return Ok(rule_emails);
                }
            }
            let mut fallback = Vec::new();
            let mut seen = HashSet::new();
            if let Some(raw_list) = config.get("recipients").and_then(|v| v.as_array()) {
                for value in raw_list {
                    if let Some(addr) = value.as_str() {
                        push_unique(&mut fallback, &mut seen, addr);
                    }
                }
            }
            Ok(fallback)
        }
    }
}

fn email_subject(item: &TicketNotification) -> String {
    match item.event {
        NotificationEvent::Created => format!("[{}] New: {}", item.project, item.title),
        NotificationEvent::Assigned => {
            format!("[{}] Assigned to you: {}", item.project, item.title)
        }
        NotificationEvent::StatusChanged => {
            format!("[{}] Status -> {}: {}", item.project, item.status, item.title)
        }
        NotificationEvent::Commented => format!("[{}] Comment on: {}", item.project, item.title),
        NotificationEvent::Deleted => format!("[{}] Deleted: {}", item.project, item.title),
        NotificationEvent::Test => format!("[{}] Integration test", item.project),
    }
}

fn render_email_bodies(config: &serde_json::Value, item: &TicketNotification) -> (String, String) {
    let brand_name = config
        .get("brand_name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&item.project);
    let brand_color = sanitize_hex_color(config.get("brand_color").and_then(|v| v.as_str()));
    let logo_url = sanitize_logo_url(config.get("logo_url").and_then(|v| v.as_str()));
    let intro_text = config
        .get("intro_text")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let default_footer = format!("Sent by {brand_name}");
    let footer_text = config
        .get("footer_text")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_footer);

    let comment_event_label;
    let event_label = match item.event {
        NotificationEvent::Created => "New issue created",
        NotificationEvent::Assigned => "Issue assigned to you",
        NotificationEvent::StatusChanged => "Issue status changed",
        NotificationEvent::Commented => {
            comment_event_label = format!(
                "New comment by {}",
                item.comment_author.as_deref().unwrap_or("a teammate")
            );
            &comment_event_label
        }
        NotificationEvent::Deleted => "Issue deleted",
        NotificationEvent::Test => "Test notification",
    };

    let status_display = match &item.old_status {
        Some(old) if item.event == NotificationEvent::StatusChanged => {
            format!("{old} -> {}", item.status)
        }
        _ => item.status.clone(),
    };
    let reporter_display = match (item.name.is_empty(), item.email.is_empty()) {
        (true, true) => "Anonymous".to_string(),
        (false, true) => item.name.clone(),
        (true, false) => item.email.clone(),
        (false, false) => format!("{} ({})", item.name, item.email),
    };
    let assignee_display = item.assignee_username.as_deref().unwrap_or("Unassigned");

    let mut plain = String::new();
    plain.push_str(brand_name);
    plain.push_str(" - ");
    plain.push_str(event_label);
    plain.push('\n');
    if !intro_text.is_empty() {
        plain.push('\n');
        plain.push_str(intro_text);
        plain.push('\n');
    }
    plain.push('\n');
    plain.push_str(&format!(
        "{}\nProject: {}\nType: {}\nStatus: {}\nPriority: {}\nReporter: {}\nAssignee: {}\n",
        item.title,
        item.project,
        item.kind,
        status_display,
        item.priority.as_str(),
        reporter_display,
        assignee_display
    ));
    if !item.description.trim().is_empty() {
        plain.push('\n');
        plain.push_str(&item.description);
        plain.push('\n');
    }
    plain.push_str(&format!("\n--\n{footer_text}\n"));

    let logo_html = logo_url
        .map(|url| {
            format!(
                r#"<img src="{}" alt="{}" style="max-height:36px;display:block;margin-bottom:10px;border:0;" />"#,
                escape_html(url),
                escape_html(brand_name)
            )
        })
        .unwrap_or_default();
    let intro_html = if intro_text.is_empty() {
        String::new()
    } else {
        format!(
            r#"<p style="margin:0 0 16px;color:#3f3f46;font-size:14px;line-height:1.5;">{}</p>"#,
            escape_html(intro_text).replace('\n', "<br>")
        )
    };
    let description_html = if item.description.trim().is_empty() {
        String::new()
    } else {
        format!(
            r#"<p style="margin:14px 0 0;color:#27272a;font-size:14px;line-height:1.55;">{}</p>"#,
            escape_html(&item.description).replace('\n', "<br>")
        )
    };

    let html = format!(
        r#"<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;"><tr><td style="height:4px;background:{brand_color};"></td></tr><tr><td style="padding:24px;">{logo_html}<div style="font-size:16px;font-weight:700;color:#18181b;margin-bottom:4px;">{brand}</div><div style="font-size:12px;font-weight:600;color:{brand_color};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:16px;">{event_label}</div>{intro_html}<div style="border:1px solid #e4e4e7;border-radius:6px;padding:16px;background:#fafafa;"><div style="font-size:16px;font-weight:600;color:#18181b;margin-bottom:10px;">{title}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;color:#52525b;"><tr><td style="padding:3px 0;width:90px;color:#71717a;">Project</td><td style="padding:3px 0;color:#18181b;">{project}</td></tr><tr><td style="padding:3px 0;color:#71717a;">Type</td><td style="padding:3px 0;color:#18181b;">{kind}</td></tr><tr><td style="padding:3px 0;color:#71717a;">Status</td><td style="padding:3px 0;color:#18181b;">{status}</td></tr><tr><td style="padding:3px 0;color:#71717a;">Priority</td><td style="padding:3px 0;color:#18181b;">{priority}</td></tr><tr><td style="padding:3px 0;color:#71717a;">Reporter</td><td style="padding:3px 0;color:#18181b;">{reporter}</td></tr><tr><td style="padding:3px 0;color:#71717a;">Assignee</td><td style="padding:3px 0;color:#18181b;">{assignee}</td></tr></table>{description_html}</div></td></tr><tr><td style="padding:14px 24px;border-top:1px solid #e4e4e7;background:#fafafa;font-size:12px;color:#71717a;">{footer}</td></tr></table></body></html>"#,
        brand_color = brand_color,
        logo_html = logo_html,
        brand = escape_html(brand_name),
        event_label = escape_html(event_label),
        intro_html = intro_html,
        title = escape_html(&item.title),
        project = escape_html(&item.project),
        kind = escape_html(&item.kind),
        status = escape_html(&status_display),
        priority = escape_html(item.priority.as_str()),
        reporter = escape_html(&reporter_display),
        assignee = escape_html(assignee_display),
        description_html = description_html,
        footer = escape_html(footer_text),
    );

    (plain, html)
}

async fn send_smtp_email(
    config: &serde_json::Value,
    recipient_strings: &[String],
    subject: &str,
    plain: String,
    html: String,
) -> Result<(), String> {
    let host = config
        .get("smtp_host")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "SMTP host is missing".to_string())?;
    let tls_mode = config
        .get("tls_mode")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("tls")
        .to_ascii_lowercase();
    let port = config
        .get("smtp_port")
        .and_then(|value| value.as_u64())
        .unwrap_or_else(|| default_smtp_port(&tls_mode) as u64) as u16;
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

    let from_mailbox: Mailbox = from
        .parse()
        .map_err(|error| format!("Invalid from email: {error}"))?;
    let mut email_builder = Message::builder().from(from_mailbox).subject(subject);
    for recipient in recipient_strings {
        let mailbox: Mailbox = recipient
            .parse()
            .map_err(|error| format!("Invalid recipient email: {error}"))?;
        email_builder = email_builder.to(mailbox);
    }
    let email = email_builder
        .multipart(
            MultiPart::alternative()
                .singlepart(SinglePart::plain(plain))
                .singlepart(SinglePart::html(html)),
        )
        .map_err(|error| error.to_string())?;

    let mut transport_builder = match tls_mode.as_str() {
        "tls" => AsyncSmtpTransport::<Tokio1Executor>::relay(host)
            .map_err(|error| error.to_string())?,
        "starttls" => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(host)
            .map_err(|error| error.to_string())?,
        "none" => {
            if !is_local_smtp_host(host) {
                return Err(
                    "Plaintext SMTP (tls_mode=none) is only allowed for local hosts".to_string(),
                );
            }
            AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(host)
        }
        other => return Err(format!("Unsupported SMTP tls_mode: {other}")),
    }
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

/// Resolves global SMTP configuration if configured, ignoring any project `enabled` flag.
pub async fn resolve_global_smtp(db: &SqlitePool) -> Option<serde_json::Value> {
    let global_row: Option<(String,)> =
        sqlx::query_as("SELECT config_json FROM global_integrations WHERE provider = 'email'")
            .fetch_optional(db)
            .await
            .ok()
            .flatten();

    let global_cfg: serde_json::Value = global_row
        .and_then(|(raw,)| serde_json::from_str(&raw).ok())
        .unwrap_or_else(|| json!({}));
    if provider_configured("email", &global_cfg) {
        Some(global_cfg)
    } else {
        None
    }
}

/// Resolves effective SMTP settings for transactional emails (e.g. invitations),
/// intentionally ignoring the project's `enabled` toggle for ticket notifications.
pub async fn resolve_smtp_for_project(
    db: &SqlitePool,
    project_id: i64,
) -> Option<serde_json::Value> {
    let project_row: Option<(String, String)> = sqlx::query_as(
        "SELECT mode, config_json FROM project_integrations
         WHERE project_id = ? AND provider = 'email'",
    )
    .bind(project_id)
    .fetch_optional(db)
    .await
    .ok()
    .flatten();

    let project_cfg: serde_json::Value = project_row
        .as_ref()
        .and_then(|(_, raw)| serde_json::from_str(raw).ok())
        .unwrap_or_else(|| json!({}));

    if let Some((mode, _)) = &project_row {
        if mode == "override" && provider_configured("email", &project_cfg) {
            return Some(project_cfg);
        }
    }

    resolve_global_smtp(db)
        .await
        .map(|global_cfg| merge_provider_inherit("email", &global_cfg, &project_cfg))
}

/// Sends a single-use password reset email using global SMTP.
/// Returns `Ok(true)` if sent, `Ok(false)` if global SMTP is not configured.
pub async fn send_password_reset_email(
    db: &SqlitePool,
    to_email: &str,
    username: &str,
    reset_url: &str,
    expires_minutes: u64,
) -> Result<bool, String> {
    let Some(config) = resolve_global_smtp(db).await else {
        return Ok(false);
    };

    let brand_name = config
        .get("brand_name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Sibita");
    let brand_color = sanitize_hex_color(config.get("brand_color").and_then(|v| v.as_str()));
    let logo_url = sanitize_logo_url(config.get("logo_url").and_then(|v| v.as_str()));
    let default_footer = format!("Sent by {brand_name}");
    let footer_text = config
        .get("footer_text")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_footer);

    let subject = format!("Reset your {brand_name} password");
    let plain = format!(
        "Hi {username},\n\n\
         We received a request to reset your password.\n\n\
         Choose a new password (this single-use link expires in {expires_minutes} minutes):\n{reset_url}\n\n\
         If you didn't request a password reset, you can safely ignore this email.\n\n\
         --\n{footer_text}\n"
    );
    let logo_html = logo_url
        .map(|url| {
            format!(
                r#"<img src="{}" alt="{}" style="max-height:36px;display:block;margin-bottom:10px;border:0;" />"#,
                escape_html(url),
                escape_html(brand_name)
            )
        })
        .unwrap_or_default();
    let html = format!(
        r#"<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;"><tr><td style="height:4px;background:{brand_color};"></td></tr><tr><td style="padding:24px;">{logo_html}<div style="font-size:16px;font-weight:700;color:#18181b;margin-bottom:4px;">{brand}</div><div style="font-size:12px;font-weight:600;color:{brand_color};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:16px;">Password reset</div><p style="margin:0 0 12px;color:#3f3f46;font-size:14px;line-height:1.5;">Hi <strong>{user}</strong>,</p><p style="margin:0 0 16px;color:#3f3f46;font-size:14px;line-height:1.5;">We received a request to reset your password.</p><p style="margin:0 0 20px;"><a href="{reset_href}" style="display:inline-block;background:{brand_color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:6px;">Reset password</a></p><p style="margin:0;color:#71717a;font-size:12px;line-height:1.5;">This single-use link expires in {expires_minutes} minutes. If you didn't request this, you can safely ignore this email. If the button doesn't work, paste this URL into your browser:<br><span style="color:#3f3f46;word-break:break-all;">{reset_text}</span></p></td></tr><tr><td style="padding:14px 24px;border-top:1px solid #e4e4e7;background:#fafafa;font-size:12px;color:#71717a;">{footer}</td></tr></table></body></html>"#,
        brand_color = brand_color,
        logo_html = logo_html,
        brand = escape_html(brand_name),
        user = escape_html(username),
        reset_href = escape_html(reset_url),
        reset_text = escape_html(reset_url),
        expires_minutes = expires_minutes,
        footer = escape_html(footer_text),
    );

    send_smtp_email(&config, &[to_email.to_string()], &subject, plain, html).await?;
    Ok(true)
}

/// Sends a branded invitation email when project or global SMTP is configured.
/// Returns `Ok(true)` if sent, `Ok(false)` if no SMTP is configured.
pub async fn send_invitation_email(
    db: &SqlitePool,
    project_id: i64,
    project_name: &str,
    to_email: &str,
    role: &str,
    invite_url: &str,
    expires_days: u64,
) -> Result<bool, String> {
    let Some(config) = resolve_smtp_for_project(db, project_id).await else {
        return Ok(false);
    };

    let brand_name = config
        .get("brand_name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(project_name);
    let brand_color = sanitize_hex_color(config.get("brand_color").and_then(|v| v.as_str()));
    let logo_url = sanitize_logo_url(config.get("logo_url").and_then(|v| v.as_str()));
    let default_footer = format!("Sent by {brand_name}");
    let footer_text = config
        .get("footer_text")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&default_footer);

    let subject = format!("You're invited to join {project_name} on {brand_name}");
    let plain = format!(
        "You have been invited to join {project_name} as {role}.\n\n\
         Accept your invitation (expires in {expires_days} days):\n{invite_url}\n\n\
         If you weren't expecting this invitation, you can ignore this email.\n\n\
         --\n{footer_text}\n"
    );
    let logo_html = logo_url
        .map(|url| {
            format!(
                r#"<img src="{}" alt="{}" style="max-height:36px;display:block;margin-bottom:10px;border:0;" />"#,
                escape_html(url),
                escape_html(brand_name)
            )
        })
        .unwrap_or_default();
    let html = format!(
        r#"<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;"><tr><td style="height:4px;background:{brand_color};"></td></tr><tr><td style="padding:24px;">{logo_html}<div style="font-size:16px;font-weight:700;color:#18181b;margin-bottom:4px;">{brand}</div><div style="font-size:12px;font-weight:600;color:{brand_color};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:16px;">Project invitation</div><p style="margin:0 0 16px;color:#3f3f46;font-size:14px;line-height:1.5;">You have been invited to join <strong>{project}</strong> as <strong>{role}</strong>.</p><p style="margin:0 0 20px;"><a href="{invite_href}" style="display:inline-block;background:{brand_color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:6px;">Accept invitation</a></p><p style="margin:0;color:#71717a;font-size:12px;line-height:1.5;">This single-use link expires in {expires_days} days. If the button doesn't work, paste this URL into your browser:<br><span style="color:#3f3f46;word-break:break-all;">{invite_text}</span></p></td></tr><tr><td style="padding:14px 24px;border-top:1px solid #e4e4e7;background:#fafafa;font-size:12px;color:#71717a;">{footer}</td></tr></table></body></html>"#,
        brand_color = brand_color,
        logo_html = logo_html,
        brand = escape_html(brand_name),
        project = escape_html(project_name),
        role = escape_html(role),
        invite_href = escape_html(invite_url),
        invite_text = escape_html(invite_url),
        expires_days = expires_days,
        footer = escape_html(footer_text),
    );

    send_smtp_email(&config, &[to_email.to_string()], &subject, plain, html).await?;
    Ok(true)
}

async fn deliver_email(
    db: &SqlitePool,
    config: &serde_json::Value,
    item: &TicketNotification,
) -> Result<(), String> {
    let recipient_strings = resolve_email_recipients(db, config, item).await?;
    if recipient_strings.is_empty() {
        return if item.event == NotificationEvent::Test {
            Err("Select at least one recipient before sending a test email".to_string())
        } else {
            Ok(())
        };
    }
    let (plain, html) = render_email_bodies(config, item);
    send_smtp_email(config, &recipient_strings, &email_subject(item), plain, html).await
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
            event: NotificationEvent::Created,
            project_id: 1,
            project: "FitTrack".into(),
            kind: "bug".into(),
            status: "New".into(),
            status_key: "new".into(),
            old_status: None,
            priority: TicketPriority::Normal,
            name: "Ada".into(),
            email: "ada@example.com".into(),
            title: "Long description".into(),
            description: "é".repeat(2500),
            assignee_id: None,
            assignee_username: None,
            actor_user_id: None,
            comment_author: None,
        };
        let out = format_discord_message(&n);
        assert_eq!(out.chars().count(), DISCORD_CONTENT_LIMIT);
        assert!(out.ends_with('…'));
    }

    #[test]
    fn smtp_local_host_guard_and_default_ports() {
        assert!(is_local_smtp_host("localhost"));
        assert!(is_local_smtp_host("127.0.0.1"));
        assert!(is_local_smtp_host("::1"));
        assert!(is_local_smtp_host("HOST.DOCKER.INTERNAL"));
        assert!(!is_local_smtp_host("mail.smtp2go.com"));
        assert!(!is_local_smtp_host("127.0.0.1.evil.test"));

        assert_eq!(default_smtp_port("tls"), 465);
        assert_eq!(default_smtp_port("starttls"), 587);
        assert_eq!(default_smtp_port("none"), 1025);
    }

    #[test]
    fn email_branding_sanitizes_and_escapes_html() {
        let item = TicketNotification {
            event: NotificationEvent::StatusChanged,
            project_id: 1,
            project: "MealShift".into(),
            kind: "bug".into(),
            status: "Done".into(),
            status_key: "done".into(),
            old_status: Some("New".into()),
            priority: TicketPriority::High,
            name: "Ada".into(),
            email: "ada@example.com".into(),
            title: "<script>alert(1)</script>".into(),
            description: "Line 1\n<b>bold</b>".into(),
            assignee_id: Some(7),
            assignee_username: Some("bob".into()),
            actor_user_id: None,
            comment_author: None,
        };
        let config = json!({
            "brand_name": "MealShift Ops",
            "brand_color": "red;background:url(x)",
            "logo_url": "javascript:alert(1)",
            "intro_text": "Heads up <team>",
            "footer_text": "Custom footer",
        });
        let (plain, html) = render_email_bodies(&config, &item);
        assert!(plain.contains("Heads up <team>"));
        assert!(plain.contains("New -> Done"));
        assert!(plain.contains("Custom footer"));
        assert!(html.contains(DEFAULT_BRAND_COLOR));
        assert!(!html.contains("javascript:"));
        assert!(!html.contains("<script>"));
        assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(html.contains("Heads up &lt;team&gt;"));
        assert!(html.contains("Line 1<br>&lt;b&gt;bold&lt;/b&gt;"));
    }

    #[tokio::test]
    async fn smtp_none_rejects_remote_host() {
        let pools = crate::db::init_pools("sqlite::memory:").await;
        let item = TicketNotification {
            event: NotificationEvent::Test,
            project_id: 1,
            project: "FitTrack".into(),
            kind: "bug".into(),
            status: "New".into(),
            status_key: "new".into(),
            old_status: None,
            priority: TicketPriority::Normal,
            name: "Ada".into(),
            email: "ada@example.com".into(),
            title: "Test".into(),
            description: String::new(),
            assignee_id: None,
            assignee_username: None,
            actor_user_id: None,
            comment_author: None,
        };
        let config = json!({
            "smtp_host": "mail.smtp2go.com",
            "smtp_port": 2525,
            "tls_mode": "none",
            "from_email": "sibita@example.com",
            "recipients": ["dev@example.com"],
        });
        let err = deliver_email(&pools.read, &config, &item)
            .await
            .expect_err("remote plaintext SMTP must be rejected");
        assert!(err.contains("only allowed for local hosts"));
    }

    #[tokio::test]
    async fn email_recipient_routing_rules() {
        let pools = crate::db::init_pools("sqlite::memory:").await;
        let pid: i64 = sqlx::query_scalar("INSERT INTO projects (name) VALUES ('MealShift') RETURNING id")
            .fetch_one(&pools.write)
            .await
            .expect("insert project");
        let owner_id: i64 = sqlx::query_scalar(
            "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
             VALUES ('owner@meal.test', 'owner', 'h', 1, 0, 1) RETURNING id",
        )
        .fetch_one(&pools.write)
        .await
        .expect("insert owner");
        let dev_id: i64 = sqlx::query_scalar(
            "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
             VALUES ('dev@meal.test', 'dev', 'h', 1, 0, 1) RETURNING id",
        )
        .fetch_one(&pools.write)
        .await
        .expect("insert dev");
        sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'owner')")
            .bind(pid)
            .bind(owner_id)
            .execute(&pools.write)
            .await
            .expect("link owner");
        sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'editor')")
            .bind(pid)
            .bind(dev_id)
            .execute(&pools.write)
            .await
            .expect("link dev");

        let created = TicketNotification {
            event: NotificationEvent::Created,
            project_id: pid,
            project: "MealShift".into(),
            kind: "bug".into(),
            status: "New".into(),
            status_key: "new".into(),
            old_status: None,
            priority: TicketPriority::Normal,
            name: "Ada".into(),
            email: "ada@example.com".into(),
            title: "T1".into(),
            description: String::new(),
            assignee_id: None,
            assignee_username: None,
            actor_user_id: None,
            comment_author: None,
        };

        // Nothing configured -> no email triggered on Created
        let r = resolve_email_recipients(&pools.read, &json!({}), &created)
            .await
            .expect("resolve empty created");
        assert!(r.is_empty());

        // Explicit per-status rules drive both Created (via initial status_key) and StatusChanged
        let cfg = json!({
            "status_rules": [
                { "status_key": "new", "recipient_user_ids": [dev_id] },
                { "status_key": "done", "recipient_user_ids": [owner_id, dev_id] }
            ]
        });
        let r = resolve_email_recipients(&pools.read, &cfg, &created)
            .await
            .expect("resolve created via new status rule");
        assert_eq!(r, vec!["dev@meal.test"]);

        // Test merge_email_inherit keeps global SMTP + project rules/branding
        let global = json!({
            "smtp_host": "mail.smtp2go.com",
            "smtp_port": 465,
            "tls_mode": "tls",
            "from_email": "sibita@genaul.com",
            "brand_name": "ShouldNotLeak"
        });
        let project = json!({
            "smtp_host": "evil.example",
            "brand_name": "MealShift",
            "status_rules": [{ "status_key": "new", "recipient_user_ids": [dev_id] }]
        });
        let merged = merge_provider_inherit("email", &global, &project);
        assert_eq!(merged["smtp_host"], "mail.smtp2go.com");
        assert_eq!(merged["brand_name"], "MealShift");
        assert!(merged["status_rules"].is_array());

        let wh_merged = merge_provider_inherit(
            "discord",
            &json!({ "webhook_url": "https://discord.example/hook", "notify_status_keys": ["new"] }),
            &json!({ "webhook_url": "https://evil.example", "notify_status_keys": ["done"] }),
        );
        assert_eq!(wh_merged["webhook_url"], "https://discord.example/hook");
        assert_eq!(wh_merged["notify_status_keys"], json!(["done"]));

        // Assigned -> only the assigned user
        let assigned = TicketNotification {
            event: NotificationEvent::Assigned,
            assignee_id: Some(dev_id),
            assignee_username: Some("dev".into()),
            ..created.clone()
        };
        let r = resolve_email_recipients(&pools.read, &cfg, &assigned)
            .await
            .expect("resolve assigned");
        assert_eq!(r, vec!["dev@meal.test"]);

        // Status change with no matching rule -> empty
        let status_skip = TicketNotification {
            event: NotificationEvent::StatusChanged,
            status: "In Progress".into(),
            status_key: "in_progress".into(),
            ..created.clone()
        };
        let r = resolve_email_recipients(&pools.read, &cfg, &status_skip)
            .await
            .expect("resolve skipped status");
        assert!(r.is_empty());

        // Status change matching rule -> both selected members
        let status_hit = TicketNotification {
            event: NotificationEvent::StatusChanged,
            status: "Done".into(),
            status_key: "done".into(),
            ..created.clone()
        };
        let r = resolve_email_recipients(&pools.read, &cfg, &status_hit)
            .await
            .expect("resolve matched status");
        assert_eq!(r.len(), 2);
        assert!(r.contains(&"owner@meal.test".to_string()));
        assert!(r.contains(&"dev@meal.test".to_string()));

        // Test with no recipients configured returns an error
        let test_item = TicketNotification {
            event: NotificationEvent::Test,
            ..created.clone()
        };
        let err = deliver_email(&pools.read, &json!({}), &test_item)
            .await
            .expect_err("test with no recipients must error");
        assert!(err.contains("Select at least one recipient"));

        // Deleted rule matches status_key="deleted"
        let deleted_cfg = json!({
            "status_rules": [
                { "status_key": "deleted", "recipient_user_ids": [owner_id] }
            ]
        });
        let deleted_item = TicketNotification {
            event: NotificationEvent::Deleted,
            status_key: "deleted".into(),
            ..created.clone()
        };
        let r = resolve_email_recipients(&pools.read, &deleted_cfg, &deleted_item)
            .await
            .expect("resolve deleted rule");
        assert_eq!(r, vec!["owner@meal.test"]);
        let r = resolve_email_recipients(&pools.read, &json!({}), &deleted_item)
            .await
            .expect("resolve empty deleted rule");
        assert!(r.is_empty());

        // Commented: notifies assignee + @mentioned members, excluding actor & deduping
        let comment_from_dev = TicketNotification {
            event: NotificationEvent::Commented,
            assignee_id: Some(owner_id),
            assignee_username: Some("owner".into()),
            actor_user_id: Some(dev_id),
            comment_author: Some("dev".into()),
            description: "cc @owner @dev @ghost mail@example.com `@owner`".into(),
            ..created.clone()
        };
        let r = resolve_email_recipients(&pools.read, &json!({}), &comment_from_dev)
            .await
            .expect("resolve comment recipients");
        assert_eq!(r, vec!["owner@meal.test"]);

        // Commented by assignee with no other mentions -> skipped (no self-email)
        let self_comment = TicketNotification {
            event: NotificationEvent::Commented,
            assignee_id: Some(owner_id),
            actor_user_id: Some(owner_id),
            comment_author: Some("owner".into()),
            description: "Checking this @owner".into(),
            ..created
        };
        let r = resolve_email_recipients(&pools.read, &json!({}), &self_comment)
            .await
            .expect("resolve self comment");
        assert!(r.is_empty());
    }

    #[test]
    fn parse_mentions_ignores_emails_and_code() {
        let out = parse_mentions(
            "Hey @Alice. check email@domain.com, `@bob`, ```\n@carol\n``` and @alice again + @dave_1",
        );
        assert_eq!(out, vec!["alice", "dave_1"]);
    }

    #[test]
    fn webhook_event_rules_match_create_delete_and_status_keys() {
        let base = TicketNotification {
            event: NotificationEvent::Created,
            project_id: 1,
            project: "MealShift".into(),
            kind: "bug".into(),
            status: "New".into(),
            status_key: "new".into(),
            old_status: None,
            priority: TicketPriority::Normal,
            name: "Ada".into(),
            email: "ada@example.com".into(),
            title: "T1".into(),
            description: String::new(),
            assignee_id: None,
            assignee_username: None,
            actor_user_id: None,
            comment_author: None,
        };
        // Default config: Created, Deleted, and StatusChanged are off until configured
        assert!(!should_deliver_webhook(&json!({}), &base));
        assert!(!should_deliver_webhook(
            &json!({}),
            &TicketNotification {
                event: NotificationEvent::Deleted,
                status_key: "deleted".into(),
                ..base.clone()
            }
        ));
        assert!(!should_deliver_webhook(
            &json!({}),
            &TicketNotification {
                event: NotificationEvent::StatusChanged,
                status_key: "done".into(),
                ..base.clone()
            }
        ));

        let cfg = json!({
            "notify_status_keys": ["New", "Done", "deleted"]
        });
        // Created matches initial status_key="new"
        assert!(should_deliver_webhook(&cfg, &base));
        // Created does NOT match when its status_key isn't in notify_status_keys
        assert!(!should_deliver_webhook(
            &cfg,
            &TicketNotification {
                status_key: "backlog".into(),
                ..base.clone()
            }
        ));
        assert!(should_deliver_webhook(
            &cfg,
            &TicketNotification {
                event: NotificationEvent::Deleted,
                status_key: "deleted".into(),
                ..base.clone()
            }
        ));
        assert!(should_deliver_webhook(
            &cfg,
            &TicketNotification {
                event: NotificationEvent::StatusChanged,
                status: "Done".into(),
                status_key: "done".into(),
                old_status: Some("New".into()),
                ..base.clone()
            }
        ));
        assert!(!should_deliver_webhook(
            &cfg,
            &TicketNotification {
                event: NotificationEvent::StatusChanged,
                status_key: "in_progress".into(),
                ..base.clone()
            }
        ));
        assert!(!should_deliver_webhook(
            &cfg,
            &TicketNotification {
                event: NotificationEvent::Commented,
                ..base
            }
        ));
    }
}
