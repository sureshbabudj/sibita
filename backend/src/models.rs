use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(rename_all = "snake_case")]
pub enum TicketPriority {
    Low,
    Normal,
    High,
}

impl TicketPriority {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Normal => "normal",
            Self::High => "high",
        }
    }

    pub fn rank(self) -> i64 {
        match self {
            Self::High => 1,
            Self::Normal => 2,
            Self::Low => 3,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Global,
    App,
}

#[derive(Debug, FromRow, Clone)]
pub struct AppRow {
    pub id: i64,
    pub name: String,
    pub created_at: String,
}

#[derive(Debug, FromRow, Clone)]
pub struct KindRow {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Kind {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub scope: Scope,
    pub created_at: String,
}

impl From<KindRow> for Kind {
    fn from(row: KindRow) -> Self {
        let scope = if row.app_id.is_none() {
            Scope::Global
        } else {
            Scope::App
        };
        Self {
            id: row.id,
            app_id: row.app_id,
            name: row.name,
            key: row.key,
            scope,
            created_at: row.created_at,
        }
    }
}

#[derive(Debug, FromRow, Clone)]
pub struct StatusRow {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub default_weight: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Status {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub default_weight: i64,
    pub scope: Scope,
}

impl From<StatusRow> for Status {
    fn from(row: StatusRow) -> Self {
        let scope = if row.app_id.is_none() {
            Scope::Global
        } else {
            Scope::App
        };
        Self {
            id: row.id,
            app_id: row.app_id,
            name: row.name,
            key: row.key,
            default_weight: row.default_weight,
            scope,
        }
    }
}

#[derive(Debug, FromRow, Clone)]
pub struct AppStatusRow {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub weight: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AppStatus {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub weight: i64,
    pub scope: Scope,
}

impl From<AppStatusRow> for AppStatus {
    fn from(row: AppStatusRow) -> Self {
        let scope = if row.app_id.is_none() {
            Scope::Global
        } else {
            Scope::App
        };
        Self {
            id: row.id,
            app_id: row.app_id,
            name: row.name,
            key: row.key,
            weight: row.weight,
            scope,
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
pub struct AppStatusInput {
    pub status_id: i64,
    pub weight: i64,
}

#[derive(Debug, Deserialize, Clone)]
pub struct LocalKindInput {
    pub name: String,
    pub key: String,
}

#[derive(Debug, Deserialize, Clone)]
pub struct LocalStatusInput {
    pub name: String,
    pub key: String,
    pub weight: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateStatusPayload {
    pub name: String,
    pub key: String,
    pub default_weight: i64,
}

#[derive(Debug, Deserialize)]
pub struct UpdateStatusPayload {
    pub name: Option<String>,
    pub key: Option<String>,
    pub default_weight: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAppStatusPayload {
    pub name: Option<String>,
    pub key: Option<String>,
    pub weight: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAppStatusesPayload {
    pub statuses: Vec<AppStatusInput>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct App {
    pub id: i64,
    pub name: String,
    pub global_kind_ids: Vec<i64>,
    pub kinds: Vec<Kind>,
    pub statuses: Vec<AppStatus>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateAppPayload {
    pub name: String,
    #[serde(default)]
    pub global_kind_ids: Vec<i64>,
    #[serde(default)]
    pub local_kinds: Vec<LocalKindInput>,
    pub statuses: Option<Vec<AppStatusInput>>,
    #[serde(default)]
    pub local_statuses: Vec<LocalStatusInput>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAppPayload {
    pub name: Option<String>,
    pub global_kind_ids: Option<Vec<i64>>,
    pub statuses: Option<Vec<AppStatusInput>>,
}

#[derive(Debug, Deserialize)]
pub struct CreateKindPayload {
    pub name: String,
    pub key: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateKindPayload {
    pub name: Option<String>,
    pub key: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub struct EffectiveParams {
    #[serde(default = "default_true")]
    pub effective: bool,
}

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct Ticket {
    pub id: i64,
    pub app_id: i64,
    pub app_name: String,
    pub kind_id: i64,
    pub kind_name: String,
    pub kind_key: String,
    pub status_id: i64,
    pub status_name: String,
    pub status_key: String,
    pub name: String,
    pub email: String,
    pub message: String,
    pub priority: TicketPriority,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct IngestPayload {
    pub app_id: i64,
    pub kind_id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub website: String, // Hidden honeypot field (must be empty)
}

#[derive(Debug, Deserialize)]
pub struct ListParams {
    pub app_id: Option<i64>,
    pub kind_id: Option<i64>,
    pub status_id: Option<i64>,
    pub priority: Option<TicketPriority>,
    pub before_id: Option<i64>,
    pub limit: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePayload {
    pub app_id: Option<i64>,
    pub kind_id: Option<i64>,
    pub status_id: Option<i64>,
    pub name: Option<String>,
    pub email: Option<String>,
    pub message: Option<String>,
    pub priority: Option<TicketPriority>,
}

pub fn trim_cap(s: &str, max_chars: usize) -> String {
    s.trim().chars().take(max_chars).collect()
}

pub fn clean_key(raw: &str, max_chars: usize) -> Result<String, crate::error::AppError> {
    let key = raw.trim().to_lowercase();
    if key.is_empty() || key.chars().count() > max_chars {
        return Err(crate::error::AppError::bad_request(
            "key must be non-empty and within length limit",
        ));
    }
    if !key
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
    {
        return Err(crate::error::AppError::bad_request(
            "key must contain only lowercase letters, numbers, '_' or '-'",
        ));
    }
    Ok(key)
}
