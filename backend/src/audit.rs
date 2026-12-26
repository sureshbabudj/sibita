use crate::auth::unix_now;
use serde_json::Value;
use sqlx::SqlitePool;

#[derive(Debug, Clone, Copy)]
pub enum AuditOutcome {
    Allowed,
    Denied,
}

impl AuditOutcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Allowed => "allowed",
            Self::Denied => "denied",
        }
    }
}

pub struct AuditEntry<'a> {
    pub actor_user_id: Option<i64>,
    pub target_user_id: Option<i64>,
    pub project_id: Option<i64>,
    pub action: &'a str,
    pub outcome: AuditOutcome,
    pub request_id: Option<&'a str>,
    pub detail: Option<Value>,
}

/// Inserts an audit record using any executor (transaction for `allowed`, pool after rollback for `denied`).
/// Never pass passwords, password hashes, raw/hashed tokens, or session IDs in `detail`.
pub async fn record<'e, E>(executor: E, entry: AuditEntry<'_>) -> Result<(), sqlx::Error>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    let detail = entry.detail.map(|v| v.to_string());
    sqlx::query(
        "INSERT INTO audit_events (ts, actor_user_id, target_user_id, project_id, action, outcome, request_id, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(unix_now())
    .bind(entry.actor_user_id)
    .bind(entry.target_user_id)
    .bind(entry.project_id)
    .bind(entry.action)
    .bind(entry.outcome.as_str())
    .bind(entry.request_id)
    .bind(detail)
    .execute(executor)
    .await?;
    Ok(())
}

/// Best-effort denied-audit helper called after a guarded transaction rolls back.
pub async fn record_denied(pool: &SqlitePool, entry: AuditEntry<'_>) {
    if let Err(err) = record(pool, entry).await {
        tracing::warn!(error = %err, "failed to record denied audit event");
    }
}
