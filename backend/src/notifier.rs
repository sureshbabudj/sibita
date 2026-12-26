use crate::models::TicketPriority;
use reqwest::Url;
use serde_json::json;
use tokio::sync::mpsc;

const DISCORD_CONTENT_LIMIT: usize = 2000;
const NOTIFY_QUEUE_CAPACITY: usize = 100;

#[derive(Debug, Clone)]
pub struct TicketNotification {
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
}

impl Notifier {
    pub fn disabled() -> Self {
        Self { tx: None }
    }

    /// Spawns a bounded background worker that drains remaining notifications on shutdown.
    pub fn spawn(
        webhook: Option<Url>,
        http: reqwest::Client,
    ) -> (Self, Option<tokio::task::JoinHandle<()>>) {
        let Some(webhook) = webhook else {
            return (Self::disabled(), None);
        };

        let (tx, mut rx) = mpsc::channel::<TicketNotification>(NOTIFY_QUEUE_CAPACITY);
        let handle = tokio::spawn(async move {
            while let Some(item) = rx.recv().await {
                let content = format_discord_message(&item);
                match http
                    .post(webhook.clone())
                    .json(&json!({
                        "content": content,
                        "allowed_mentions": { "parse": [] },
                    }))
                    .send()
                    .await
                {
                    Ok(resp) if !resp.status().is_success() => {
                        tracing::warn!(status = %resp.status(), "discord webhook returned error");
                    }
                    Err(err) => {
                        tracing::warn!(error = %err, "discord webhook request failed");
                    }
                    Ok(_) => {}
                }
            }
        });

        (Self { tx: Some(tx) }, Some(handle))
    }

    pub fn enqueue(&self, notification: TicketNotification) {
        let Some(tx) = &self.tx else {
            return;
        };
        if let Err(err) = tx.try_send(notification) {
            tracing::warn!(error = %err, "dropping discord notification; queue full or closed");
        }
    }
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
