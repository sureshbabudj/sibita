use crate::{
    auth::{check_origin, require_auth, require_project_role, Role},
    db,
    error::AppError,
    models::{
        clean_http_url, trim_cap, CreateAttachmentPayload, CreateCommentPayload,
        CreateWorkLogPayload, TicketAssignee, TicketAttachment, TicketComment, TicketDetails,
        TicketHistoryEntry, TicketPriority, TicketWorkLog, UpdateWorkLogPayload,
        VoteToggleResponse, WatchToggleResponse,
    },
    notifier::{NotificationEvent, TicketNotification},
    AppState,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use std::sync::Arc;

async fn ticket_project_id(pool: &sqlx::SqlitePool, ticket_id: i64) -> Result<i64, AppError> {
    let row: Option<(i64,)> = sqlx::query_as("SELECT project_id FROM tickets WHERE id = ?")
        .bind(ticket_id)
        .fetch_optional(pool)
        .await?;
    row.map(|(pid,)| pid).ok_or(AppError::NotFound)
}

pub async fn get_ticket_details(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<TicketDetails>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;

    let comments = sqlx::query_as::<_, TicketComment>(
        "SELECT c.id, c.ticket_id, c.user_id, COALESCE(u.username, 'Deleted user') AS username,
                c.body, c.created_at
         FROM ticket_comments c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.ticket_id = ?
         ORDER BY c.id DESC
         LIMIT 50",
    )
    .bind(id)
    .fetch_all(&state.read_db)
    .await?;

    let work_logs = sqlx::query_as::<_, TicketWorkLog>(
        "SELECT w.id, w.ticket_id, w.user_id, COALESCE(u.username, 'Deleted user') AS username,
                w.minutes, w.note, w.created_at
         FROM ticket_work_logs w
         LEFT JOIN users u ON u.id = w.user_id
         WHERE w.ticket_id = ?
         ORDER BY w.id DESC
         LIMIT 50",
    )
    .bind(id)
    .fetch_all(&state.read_db)
    .await?;

    let attachments = sqlx::query_as::<_, TicketAttachment>(
        "SELECT a.id, a.ticket_id, a.user_id, COALESCE(u.username, 'Deleted user') AS username,
                a.name, a.url, a.created_at
         FROM ticket_attachments a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.ticket_id = ?
         ORDER BY a.id DESC
         LIMIT 50",
    )
    .bind(id)
    .fetch_all(&state.read_db)
    .await?;

    let history = sqlx::query_as::<_, TicketHistoryEntry>(
        "SELECT h.id, h.ticket_id, h.user_id, COALESCE(u.username, 'System') AS username,
                h.field, h.old_value, h.new_value, h.created_at
         FROM ticket_history h
         LEFT JOIN users u ON u.id = h.user_id
         WHERE h.ticket_id = ?
         ORDER BY h.id DESC
         LIMIT 100",
    )
    .bind(id)
    .fetch_all(&state.read_db)
    .await?;

    let assignees = sqlx::query_as::<_, TicketAssignee>(
        "SELECT u.id, u.username
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ? AND u.is_active = 1
         ORDER BY u.username COLLATE NOCASE ASC",
    )
    .bind(project_id)
    .fetch_all(&state.read_db)
    .await?;

    // Single round trip for vote/watch totals and current-user flags.
    let (votes_count, has_voted, watchers_count, is_watching): (i64, i64, i64, i64) =
        sqlx::query_as(
            "SELECT
                (SELECT COUNT(*) FROM ticket_votes WHERE ticket_id = ?),
                EXISTS(SELECT 1 FROM ticket_votes WHERE ticket_id = ? AND user_id = ?),
                (SELECT COUNT(*) FROM ticket_watchers WHERE ticket_id = ?),
                EXISTS(SELECT 1 FROM ticket_watchers WHERE ticket_id = ? AND user_id = ?)",
        )
        .bind(id)
        .bind(id)
        .bind(user.id)
        .bind(id)
        .bind(id)
        .bind(user.id)
        .fetch_one(&state.read_db)
        .await?;

    Ok(Json(TicketDetails {
        comments,
        work_logs,
        attachments,
        history,
        assignees,
        votes_count,
        has_voted: has_voted != 0,
        watchers_count,
        is_watching: is_watching != 0,
    }))
}

pub async fn create_comment(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<CreateCommentPayload>,
) -> Result<(StatusCode, Json<TicketComment>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;

    let text = trim_cap(&body.body, 2000);
    if text.is_empty() {
        return Err(AppError::bad_request("comment body cannot be empty"));
    }

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let comment_id = sqlx::query(
        "INSERT INTO ticket_comments (ticket_id, user_id, body) VALUES (?, ?, ?)",
    )
    .bind(id)
    .bind(user.id)
    .bind(&text)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    sqlx::query("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let comment = sqlx::query_as::<_, TicketComment>(
        "SELECT c.id, c.ticket_id, c.user_id, COALESCE(u.username, 'Deleted user') AS username,
                c.body, c.created_at
         FROM ticket_comments c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.id = ?",
    )
    .bind(comment_id)
    .fetch_one(&state.read_db)
    .await?;

    if let Ok(Some(meta)) = sqlx::query_as::<_, (String, String, String, String, String, String, String, Option<i64>, Option<String>)>(
        "SELECT p.name, k.name, s.name, s.key, t.priority, t.title, t.email,
                t.assignee_id, u.username
         FROM tickets t
         JOIN projects p ON p.id = t.project_id
         JOIN kinds k ON k.id = t.kind_id
         JOIN statuses s ON s.id = t.status_id
         LEFT JOIN users u ON u.id = t.assignee_id
         WHERE t.id = ?",
    )
    .bind(id)
    .fetch_optional(&state.read_db)
    .await
    {
        let (
            project_name,
            kind_name,
            status_name,
            status_key,
            priority_str,
            title,
            reporter_email,
            assignee_id,
            assignee_username,
        ) = meta;
        let priority = match priority_str.as_str() {
            "high" => TicketPriority::High,
            "low" => TicketPriority::Low,
            _ => TicketPriority::Normal,
        };
        state.notifier.enqueue(TicketNotification {
            event: NotificationEvent::Commented,
            project_id,
            project: project_name,
            kind: kind_name,
            status: status_name,
            status_key,
            old_status: None,
            priority,
            name: comment.username.clone(),
            email: reporter_email,
            title,
            description: text,
            assignee_id,
            assignee_username,
            actor_user_id: Some(user.id),
            comment_author: Some(comment.username.clone()),
        });
    }

    Ok((StatusCode::CREATED, Json(comment)))
}

pub async fn update_comment(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((id, comment_id)): Path<(i64, i64)>,
    Json(body): Json<CreateCommentPayload>,
) -> Result<Json<TicketComment>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;

    let author: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT user_id FROM ticket_comments WHERE id = ? AND ticket_id = ?")
            .bind(comment_id)
            .bind(id)
            .fetch_optional(&state.read_db)
            .await?;
    let Some((author_id,)) = author else {
        return Err(AppError::NotFound);
    };
    if author_id != Some(user.id) {
        require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    }

    let text = trim_cap(&body.body, 2000);
    if text.is_empty() {
        return Err(AppError::bad_request("comment body cannot be empty"));
    }

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query("UPDATE ticket_comments SET body = ? WHERE id = ? AND ticket_id = ?")
        .bind(&text)
        .bind(comment_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let comment = sqlx::query_as::<_, TicketComment>(
        "SELECT c.id, c.ticket_id, c.user_id, COALESCE(u.username, 'Deleted user') AS username,
                c.body, c.created_at
         FROM ticket_comments c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.id = ?",
    )
    .bind(comment_id)
    .fetch_one(&state.read_db)
    .await?;

    Ok(Json(comment))
}

pub async fn delete_comment(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((id, comment_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;

    let author: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT user_id FROM ticket_comments WHERE id = ? AND ticket_id = ?")
            .bind(comment_id)
            .bind(id)
            .fetch_optional(&state.read_db)
            .await?;
    let Some((author_id,)) = author else {
        return Err(AppError::NotFound);
    };

    if author_id != Some(user.id) {
        require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    }

    sqlx::query("DELETE FROM ticket_comments WHERE id = ? AND ticket_id = ?")
        .bind(comment_id)
        .bind(id)
        .execute(&state.write_db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn create_work_log(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<CreateWorkLogPayload>,
) -> Result<(StatusCode, Json<TicketWorkLog>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Editor).await?;

    if !(1..=10_080).contains(&body.minutes) {
        return Err(AppError::bad_request(
            "logged time must be between 1 and 10080 minutes",
        ));
    }
    let note = trim_cap(&body.note, 500);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let log_id = sqlx::query(
        "INSERT INTO ticket_work_logs (ticket_id, user_id, minutes, note) VALUES (?, ?, ?, ?)",
    )
    .bind(id)
    .bind(user.id)
    .bind(body.minutes)
    .bind(&note)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    sqlx::query("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let row = sqlx::query_as::<_, TicketWorkLog>(
        "SELECT w.id, w.ticket_id, w.user_id, COALESCE(u.username, 'Deleted user') AS username,
                w.minutes, w.note, w.created_at
         FROM ticket_work_logs w
         LEFT JOIN users u ON u.id = w.user_id
         WHERE w.id = ?",
    )
    .bind(log_id)
    .fetch_one(&state.read_db)
    .await?;

    Ok((StatusCode::CREATED, Json(row)))
}

pub async fn update_work_log(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((id, log_id)): Path<(i64, i64)>,
    Json(body): Json<UpdateWorkLogPayload>,
) -> Result<Json<TicketWorkLog>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;

    let author: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT user_id FROM ticket_work_logs WHERE id = ? AND ticket_id = ?")
            .bind(log_id)
            .bind(id)
            .fetch_optional(&state.read_db)
            .await?;
    let Some((author_id,)) = author else {
        return Err(AppError::NotFound);
    };
    if author_id != Some(user.id) {
        require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    }

    if let Some(mins) = body.minutes {
        if !(1..=10_080).contains(&mins) {
            return Err(AppError::bad_request(
                "logged time must be between 1 and 10080 minutes",
            ));
        }
    }
    let note = body.note.as_deref().map(|s| trim_cap(s, 500));

    let mut tx = db::begin_immediate(&state.write_db).await?;
    sqlx::query(
        "UPDATE ticket_work_logs
         SET minutes = COALESCE(?, minutes),
             note = COALESCE(?, note)
         WHERE id = ? AND ticket_id = ?",
    )
    .bind(body.minutes)
    .bind(note.as_deref())
    .bind(log_id)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    sqlx::query("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let row = sqlx::query_as::<_, TicketWorkLog>(
        "SELECT w.id, w.ticket_id, w.user_id, COALESCE(u.username, 'Deleted user') AS username,
                w.minutes, w.note, w.created_at
         FROM ticket_work_logs w
         LEFT JOIN users u ON u.id = w.user_id
         WHERE w.id = ?",
    )
    .bind(log_id)
    .fetch_one(&state.read_db)
    .await?;

    Ok(Json(row))
}

pub async fn delete_work_log(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((id, log_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;

    let author: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT user_id FROM ticket_work_logs WHERE id = ? AND ticket_id = ?")
            .bind(log_id)
            .bind(id)
            .fetch_optional(&state.read_db)
            .await?;
    let Some((author_id,)) = author else {
        return Err(AppError::NotFound);
    };
    if author_id != Some(user.id) {
        require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    }

    sqlx::query("DELETE FROM ticket_work_logs WHERE id = ? AND ticket_id = ?")
        .bind(log_id)
        .bind(id)
        .execute(&state.write_db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn create_attachment(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<CreateAttachmentPayload>,
) -> Result<(StatusCode, Json<TicketAttachment>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Editor).await?;

    let name = trim_cap(&body.name, 120);
    if name.is_empty() {
        return Err(AppError::bad_request("attachment name cannot be empty"));
    }
    let url = clean_http_url(&body.url)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let att_id = sqlx::query(
        "INSERT INTO ticket_attachments (ticket_id, user_id, name, url) VALUES (?, ?, ?, ?)",
    )
    .bind(id)
    .bind(user.id)
    .bind(&name)
    .bind(&url)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    sqlx::query("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let row = sqlx::query_as::<_, TicketAttachment>(
        "SELECT a.id, a.ticket_id, a.user_id, COALESCE(u.username, 'Deleted user') AS username,
                a.name, a.url, a.created_at
         FROM ticket_attachments a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.id = ?",
    )
    .bind(att_id)
    .fetch_one(&state.read_db)
    .await?;

    Ok((StatusCode::CREATED, Json(row)))
}

pub async fn delete_attachment(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((id, att_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;

    let author: Option<(Option<i64>,)> =
        sqlx::query_as("SELECT user_id FROM ticket_attachments WHERE id = ? AND ticket_id = ?")
            .bind(att_id)
            .bind(id)
            .fetch_optional(&state.read_db)
            .await?;
    let Some((author_id,)) = author else {
        return Err(AppError::NotFound);
    };
    if author_id != Some(user.id) {
        require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    }

    sqlx::query("DELETE FROM ticket_attachments WHERE id = ? AND ticket_id = ?")
        .bind(att_id)
        .bind(id)
        .execute(&state.write_db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn toggle_vote(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<VoteToggleResponse>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let deleted = sqlx::query("DELETE FROM ticket_votes WHERE ticket_id = ? AND user_id = ?")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();

    let has_voted = if deleted > 0 {
        false
    } else {
        sqlx::query("INSERT INTO ticket_votes (ticket_id, user_id) VALUES (?, ?)")
            .bind(id)
            .bind(user.id)
            .execute(&mut *tx)
            .await?;
        true
    };

    let (votes_count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM ticket_votes WHERE ticket_id = ?")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    tx.commit().await?;

    Ok(Json(VoteToggleResponse {
        votes_count,
        has_voted,
    }))
}

pub async fn toggle_watch(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<WatchToggleResponse>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    let project_id = ticket_project_id(&state.read_db, id).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let deleted = sqlx::query("DELETE FROM ticket_watchers WHERE ticket_id = ? AND user_id = ?")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();

    let is_watching = if deleted > 0 {
        false
    } else {
        sqlx::query("INSERT INTO ticket_watchers (ticket_id, user_id) VALUES (?, ?)")
            .bind(id)
            .bind(user.id)
            .execute(&mut *tx)
            .await?;
        true
    };

    let (watchers_count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM ticket_watchers WHERE ticket_id = ?")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    tx.commit().await?;

    Ok(Json(WatchToggleResponse {
        watchers_count,
        is_watching,
    }))
}
