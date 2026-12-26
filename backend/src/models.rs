use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(rename_all = "snake_case")]
pub enum TicketStatus {
    New,
    InProgress,
    Done,
}

impl TicketStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::New => "new",
            Self::InProgress => "in_progress",
            Self::Done => "done",
        }
    }
}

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
pub enum KindScope {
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
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Kind {
    pub id: i64,
    pub app_id: Option<i64>,
    pub name: String,
    pub scope: KindScope,
    pub created_at: String,
}

impl From<KindRow> for Kind {
    fn from(row: KindRow) -> Self {
        let scope = if row.app_id.is_none() {
            KindScope::Global
        } else {
            KindScope::App
        };
        Self {
            id: row.id,
            app_id: row.app_id,
            name: row.name,
            scope,
            created_at: row.created_at,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct App {
    pub id: i64,
    pub name: String,
    pub global_kind_ids: Vec<i64>,
    pub kinds: Vec<Kind>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateAppPayload {
    pub name: String,
    #[serde(default)]
    pub global_kind_ids: Vec<i64>,
    #[serde(default)]
    pub local_kinds: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateAppPayload {
    pub name: Option<String>,
    pub global_kind_ids: Option<Vec<i64>>,
}

#[derive(Debug, Deserialize)]
pub struct KindPayload {
    pub name: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub struct KindListParams {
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
    pub name: String,
    pub email: String,
    pub message: String,
    pub status: TicketStatus,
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
    pub status: Option<TicketStatus>,
    pub priority: Option<TicketPriority>,
    pub before_id: Option<i64>,
    pub limit: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePayload {
    pub app_id: Option<i64>,
    pub kind_id: Option<i64>,
    pub name: Option<String>,
    pub email: Option<String>,
    pub message: Option<String>,
    pub status: Option<TicketStatus>,
    pub priority: Option<TicketPriority>,
}

pub fn trim_cap(s: &str, max_chars: usize) -> String {
    s.trim().chars().take(max_chars).collect()
}
