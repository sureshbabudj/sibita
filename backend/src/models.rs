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
    Project,
}

#[derive(Debug, FromRow, Clone)]
pub struct ProjectRow {
    pub id: i64,
    pub name: String,
    pub created_at: String,
}

#[derive(Debug, FromRow, Clone)]
pub struct KindRow {
    pub id: i64,
    pub project_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Kind {
    pub id: i64,
    pub project_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub scope: Scope,
    pub created_at: String,
}

impl From<KindRow> for Kind {
    fn from(row: KindRow) -> Self {
        let scope = if row.project_id.is_none() {
            Scope::Global
        } else {
            Scope::Project
        };
        Self {
            id: row.id,
            project_id: row.project_id,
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
    pub project_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub default_weight: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Status {
    pub id: i64,
    pub project_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub default_weight: i64,
    pub scope: Scope,
}

impl From<StatusRow> for Status {
    fn from(row: StatusRow) -> Self {
        let scope = if row.project_id.is_none() {
            Scope::Global
        } else {
            Scope::Project
        };
        Self {
            id: row.id,
            project_id: row.project_id,
            name: row.name,
            key: row.key,
            default_weight: row.default_weight,
            scope,
        }
    }
}

#[derive(Debug, FromRow, Clone)]
pub struct ProjectStatusRow {
    pub id: i64,
    pub project_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub weight: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProjectStatus {
    pub id: i64,
    pub project_id: Option<i64>,
    pub name: String,
    pub key: String,
    pub weight: i64,
    pub scope: Scope,
}

impl From<ProjectStatusRow> for ProjectStatus {
    fn from(row: ProjectStatusRow) -> Self {
        let scope = if row.project_id.is_none() {
            Scope::Global
        } else {
            Scope::Project
        };
        Self {
            id: row.id,
            project_id: row.project_id,
            name: row.name,
            key: row.key,
            weight: row.weight,
            scope,
        }
    }
}

#[derive(Debug, Deserialize, Clone)]
pub struct ProjectStatusInput {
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
pub struct UpdateProjectStatusPayload {
    pub name: Option<String>,
    pub key: Option<String>,
    pub weight: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProjectStatusesPayload {
    pub statuses: Vec<ProjectStatusInput>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Project {
    pub id: i64,
    pub name: String,
    pub global_kind_ids: Vec<i64>,
    pub kinds: Vec<Kind>,
    pub statuses: Vec<ProjectStatus>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectPayload {
    pub name: String,
    #[serde(default)]
    pub global_kind_ids: Vec<i64>,
    #[serde(default)]
    pub local_kinds: Vec<LocalKindInput>,
    pub statuses: Option<Vec<ProjectStatusInput>>,
    #[serde(default)]
    pub local_statuses: Vec<LocalStatusInput>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProjectPayload {
    pub name: Option<String>,
    pub global_kind_ids: Option<Vec<i64>>,
    pub statuses: Option<Vec<ProjectStatusInput>>,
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
    pub project_id: i64,
    pub project_name: String,
    pub kind_id: i64,
    pub kind_name: String,
    pub kind_key: String,
    pub status_id: i64,
    pub status_name: String,
    pub status_key: String,
    pub name: String,
    pub email: String,
    pub title: String,
    pub description: String,
    pub priority: TicketPriority,
    #[serde(default)]
    pub assignee_id: Option<i64>,
    #[serde(default)]
    pub assignee_username: Option<String>,
    #[serde(default)]
    pub labels: String,
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct TicketComment {
    pub id: i64,
    pub ticket_id: i64,
    pub user_id: Option<i64>,
    pub username: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct TicketWorkLog {
    pub id: i64,
    pub ticket_id: i64,
    pub user_id: Option<i64>,
    pub username: String,
    pub minutes: i64,
    pub note: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct TicketAttachment {
    pub id: i64,
    pub ticket_id: i64,
    pub user_id: Option<i64>,
    pub username: String,
    pub name: String,
    pub url: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct TicketHistoryEntry {
    pub id: i64,
    pub ticket_id: i64,
    pub user_id: Option<i64>,
    pub username: String,
    pub field: String,
    pub old_value: String,
    pub new_value: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct TicketAssignee {
    pub id: i64,
    pub username: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TicketDetails {
    pub comments: Vec<TicketComment>,
    pub work_logs: Vec<TicketWorkLog>,
    pub attachments: Vec<TicketAttachment>,
    pub history: Vec<TicketHistoryEntry>,
    pub assignees: Vec<TicketAssignee>,
    pub votes_count: i64,
    pub has_voted: bool,
    pub watchers_count: i64,
    pub is_watching: bool,
}

#[derive(Debug, Deserialize)]
pub struct CreateCommentPayload {
    pub body: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateWorkLogPayload {
    pub minutes: i64,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateWorkLogPayload {
    pub minutes: Option<i64>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateAttachmentPayload {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Serialize)]
pub struct VoteToggleResponse {
    pub votes_count: i64,
    pub has_voted: bool,
}

#[derive(Debug, Serialize)]
pub struct WatchToggleResponse {
    pub watchers_count: i64,
    pub is_watching: bool,
}

#[derive(Debug, Deserialize)]
pub struct CreateTicketPayload {
    pub project_id: i64,
    pub kind_id: i64,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub priority: Option<TicketPriority>,
}

#[derive(Debug, Deserialize)]
pub struct IngestPayload {
    pub project_id: i64,
    pub kind_id: i64,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub title: String,
    #[serde(default, alias = "message")]
    pub description: String,
    #[serde(default)]
    pub website: String, // Hidden honeypot field (must be empty)
}

#[derive(Debug, Deserialize)]
pub struct ListParams {
    pub project_id: Option<i64>,
    pub kind_id: Option<i64>,
    pub status_id: Option<i64>,
    pub priority: Option<TicketPriority>,
    pub assignee_id: Option<i64>,
    pub q: Option<String>,
    pub before_id: Option<i64>,
    pub limit: Option<u32>,
    pub sort: Option<TicketSort>,
    pub view: Option<TicketView>,
    /// Opaque position returned in `x-next-cursor`; only valid with the same `sort`.
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TicketSort {
    Priority,
    Newest,
    Oldest,
    Project,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TicketView {
    Triage,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePayload {
    pub project_id: Option<i64>,
    pub kind_id: Option<i64>,
    pub status_id: Option<i64>,
    pub name: Option<String>,
    pub email: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub priority: Option<TicketPriority>,
    pub assignee_id: Option<i64>,
    #[serde(default)]
    pub clear_assignee: bool,
    pub labels: Option<String>,
}

pub fn clean_labels(raw: &str) -> String {
    let mut seen = Vec::<String>::new();
    for part in raw.split(',') {
        let trimmed = trim_cap(part, 32);
        if trimmed.is_empty() {
            continue;
        }
        if !seen.iter().any(|s| s.eq_ignore_ascii_case(&trimmed)) {
            seen.push(trimmed);
            if seen.len() >= 10 {
                break;
            }
        }
    }
    seen.join(",")
}

pub fn clean_http_url(raw: &str) -> Result<String, crate::error::AppError> {
    let url = trim_cap(raw, 500);
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err(crate::error::AppError::bad_request(
            "attachment URL must start with https:// or http://",
        ));
    }
    Ok(url)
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

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct IntegrationConfigView {
    pub provider: String,
    pub enabled: bool,
    pub mode: String,
    pub inherited: bool,
    pub config: serde_json::Value,
}

#[derive(Debug, Deserialize, Clone)]
pub struct IntegrationUpdatePayload {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_inherit_mode")]
    pub mode: String,
    #[serde(default)]
    pub config: serde_json::Value,
}

fn default_inherit_mode() -> String {
    "inherit".to_string()
}
