use crate::{
    auth::{check_origin, require_auth, require_project_member_role, require_project_role, Role},
    db,
    error::AppError,
    models::{
        clean_labels, trim_cap, CreateTicketPayload, ListParams, Ticket, TicketPriority,
        TicketSort, TicketView, UpdatePayload,
    },
    notifier::{NotificationEvent, TicketNotification},
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    Json,
};
use sqlx::{FromRow, QueryBuilder, Sqlite};
use std::sync::Arc;

const TICKET_SELECT: &str = "SELECT t.id, t.project_id, p.name AS project_name,
        t.kind_id, k.name AS kind_name, k.key AS kind_key,
        t.status_id, s.name AS status_name, s.key AS status_key,
        t.name, t.email, t.title, t.description, t.priority,
        t.assignee_id, u.username AS assignee_username,
        t.labels, t.created_at, COALESCE(t.updated_at, t.created_at) AS updated_at
 FROM tickets t
 JOIN projects p ON p.id = t.project_id
 JOIN kinds k ON k.id = t.kind_id
 JOIN statuses s ON s.id = t.status_id
 LEFT JOIN users u ON u.id = t.assignee_id";

#[derive(FromRow)]
struct CurrentTicketMeta {
    project_id: i64,
    project_name: String,
    kind_id: i64,
    kind_name: String,
    status_id: i64,
    status_name: String,
    priority: String,
    assignee_id: Option<i64>,
    assignee_username: Option<String>,
    labels: String,
    name: String,
    email: String,
    title: String,
    description: String,
}

#[derive(serde::Serialize)]
pub struct ProjectOpenCount {
    pub project_id: i64,
    pub open: i64,
}

#[derive(serde::Serialize)]
pub struct TicketCounts {
    pub all: i64,
    pub triage: i64,
    pub mine: i64,
    pub open_by_project: Vec<ProjectOpenCount>,
}

/// Filters shared by the ticket list and its counts. Every word of `q` must appear in the
/// title, description, reporter, or labels. A number also matches the ID; `#number` matches
/// only the ID.
/// Plain `LIKE` keeps writes free of index upkeep and is ASCII case-insensitive.
fn push_filters(qb: &mut QueryBuilder<'_, Sqlite>, params: &ListParams) {
    if let Some(kind_id) = params.kind_id {
        qb.push(" AND t.kind_id = ").push_bind(kind_id);
    }
    if let Some(status_id) = params.status_id {
        qb.push(" AND t.status_id = ").push_bind(status_id);
    }
    if let Some(priority) = params.priority {
        qb.push(" AND t.priority = ").push_bind(priority);
    }
    if let Some(assignee_id) = params.assignee_id {
        qb.push(" AND t.assignee_id = ").push_bind(assignee_id);
    }
    let q = params.q.as_deref().unwrap_or_default();
    for term in q.split_whitespace().take(5) {
        if let Some(id) = term.strip_prefix('#').and_then(|n| n.parse::<i64>().ok()) {
            qb.push(" AND t.id = ").push_bind(id);
            continue;
        }
        let escaped: String = term
            .chars()
            .take(64)
            .flat_map(|c| {
                matches!(c, '%' | '_' | '\\')
                    .then_some('\\')
                    .into_iter()
                    .chain([c])
            })
            .collect();
        let pattern = format!("%{escaped}%");
        qb.push(" AND (");
        for column in ["title", "description", "name", "email", "labels"] {
            qb.push(format!("t.{column} LIKE "))
                .push_bind(pattern.clone())
                .push(" ESCAPE '\\' OR ");
        }
        match term.parse::<i64>() {
            Ok(id) => qb.push("t.id = ").push_bind(id),
            Err(_) => qb.push("0"),
        };
        qb.push(")");
    }
}

#[derive(serde::Serialize, FromRow)]
pub struct AssigneeOption {
    pub id: i64,
    pub username: String,
}

/// Members of the visible projects, used to fill the assignee filter.
pub async fn list_assignees(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<ListParams>,
) -> Result<Json<Vec<AssigneeOption>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    let mut qb = QueryBuilder::new(
        "SELECT DISTINCT u.id, u.username FROM project_members pm
         JOIN users u ON u.id = pm.user_id WHERE 1=1",
    );
    if let Some(project_id) = params.project_id {
        require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;
        qb.push(" AND pm.project_id = ").push_bind(project_id);
    } else if !user.is_superadmin {
        qb.push(" AND pm.project_id IN (SELECT project_id FROM project_members WHERE user_id = ")
            .push_bind(user.id)
            .push(")");
    }
    qb.push(" ORDER BY u.username COLLATE NOCASE");
    let rows = qb
        .build_query_as::<AssigneeOption>()
        .fetch_all(&state.read_db)
        .await?;
    Ok(Json(rows))
}

pub async fn get_ticket_counts(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<ListParams>,
) -> Result<Json<TicketCounts>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;

    if let Some(project_id) = params.project_id {
        require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;
    }

    let mut qb = QueryBuilder::new(
        "SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN LOWER(s.key) IN ('new', 'backlog', 'waitlist') THEN 1 ELSE 0 END), 0) AS triage,
                COALESCE(SUM(CASE WHEN t.assignee_id = ",
    );
    qb.push_bind(user.id).push(
        " THEN 1 ELSE 0 END), 0) AS mine
         FROM tickets t
         JOIN statuses s ON s.id = t.status_id
         WHERE 1=1",
    );

    if let Some(project_id) = params.project_id {
        qb.push(" AND t.project_id = ").push_bind(project_id);
    } else if !user.is_superadmin {
        qb.push(" AND t.project_id IN (SELECT project_id FROM project_members WHERE user_id = ")
            .push_bind(user.id)
            .push(")");
    }
    push_filters(&mut qb, &params);

    let (all, triage, mine): (i64, i64, i64) = qb
        .build_query_as()
        .fetch_one(&state.read_db)
        .await?;

    let mut pqb = QueryBuilder::new(
        "SELECT t.project_id,
                COALESCE(SUM(CASE WHEN LOWER(s.key) != 'done' THEN 1 ELSE 0 END), 0) AS open
         FROM tickets t
         JOIN statuses s ON s.id = t.status_id
         WHERE 1=1",
    );
    if let Some(project_id) = params.project_id {
        pqb.push(" AND t.project_id = ").push_bind(project_id);
    } else if !user.is_superadmin {
        pqb.push(" AND t.project_id IN (SELECT project_id FROM project_members WHERE user_id = ")
            .push_bind(user.id)
            .push(")");
    }
    pqb.push(" GROUP BY t.project_id");
    let open_rows: Vec<(i64, i64)> = pqb
        .build_query_as()
        .fetch_all(&state.read_db)
        .await?;
    let open_by_project = open_rows
        .into_iter()
        .map(|(project_id, open)| ProjectOpenCount { project_id, open })
        .collect();

    Ok(Json(TicketCounts {
        all,
        triage,
        mine,
        open_by_project,
    }))
}

pub async fn list_tickets(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<ListParams>,
) -> Result<(HeaderMap, Json<Vec<Ticket>>), AppError> {
    let user = require_auth(&state.read_db, &headers).await?;

    if let Some(project_id) = params.project_id {
        require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;
    }

    let mut qb = QueryBuilder::new(TICKET_SELECT);
    qb.push(" WHERE 1=1");

    if let Some(project_id) = params.project_id {
        qb.push(" AND t.project_id = ").push_bind(project_id);
    } else if !user.is_superadmin {
        // Non-superadmin cross-project scoping closes cross-project ticket leakage.
        qb.push(" AND t.project_id IN (SELECT project_id FROM project_members WHERE user_id = ")
            .push_bind(user.id)
            .push(")");
    }

    push_filters(&mut qb, &params);
    if params.view == Some(TicketView::Triage) {
        qb.push(" AND LOWER(s.key) IN ('new', 'backlog', 'waitlist')");
    }
    if let Some(before_id) = params.before_id {
        qb.push(" AND t.id < ").push_bind(before_id);
    }
    // `before_id` only pages correctly in ID order.
    let sort = params.sort.unwrap_or(match params.before_id {
        Some(_) => TicketSort::Newest,
        None => TicketSort::Priority,
    });
    if let Some(cursor) = &params.cursor {
        push_cursor(&mut qb, sort, cursor)?;
    }

    let max_limit = state.settings.snapshot().max_list_limit;
    let limit = params.limit.unwrap_or(max_limit).clamp(1, max_limit);
    qb.push(match sort {
        TicketSort::Priority => " ORDER BY t.priority_rank ASC, t.id DESC",
        TicketSort::Newest => " ORDER BY t.id DESC",
        TicketSort::Oldest => " ORDER BY t.id ASC",
        TicketSort::Project => " ORDER BY p.name COLLATE NOCASE ASC, t.id DESC",
    });
    // Paging is opt-in: one extra row tells whether another page exists, and plain list
    // requests should not pay for reading it.
    let paged = params.sort.is_some() || params.cursor.is_some();
    qb.push(" LIMIT ")
        .push_bind(i64::from(limit) + i64::from(paged));

    let mut rows = qb
        .build_query_as::<Ticket>()
        .fetch_all(&state.read_db)
        .await?;

    let mut response_headers = HeaderMap::new();
    if rows.len() > limit as usize {
        rows.truncate(limit as usize);
        if let Some(last) = rows.last() {
            let cursor = match sort {
                TicketSort::Priority => format!("{}:{}", last.priority.rank(), last.id),
                TicketSort::Newest | TicketSort::Oldest => last.id.to_string(),
                TicketSort::Project => format!("{}:{}", last.project_id, last.id),
            };
            if let Ok(value) = HeaderValue::from_str(&cursor) {
                response_headers.insert("x-next-cursor", value);
            }
        }
    }
    Ok((response_headers, Json(rows)))
}

/// Restricts the query to rows after `cursor` in the order given by `sort`.
fn push_cursor(
    qb: &mut QueryBuilder<'_, Sqlite>,
    sort: TicketSort,
    cursor: &str,
) -> Result<(), AppError> {
    let invalid = || AppError::bad_request("invalid cursor");
    let (key, id) = match cursor.split_once(':') {
        Some((key, id)) => (Some(key.parse::<i64>().map_err(|_| invalid())?), id),
        None => (None, cursor),
    };
    let id: i64 = id.parse().map_err(|_| invalid())?;

    match (sort, key) {
        (TicketSort::Priority, Some(rank)) => {
            qb.push(" AND (t.priority_rank > ")
                .push_bind(rank)
                .push(" OR (t.priority_rank = ")
                .push_bind(rank)
                .push(" AND t.id < ")
                .push_bind(id)
                .push("))");
        }
        (TicketSort::Newest, None) => {
            qb.push(" AND t.id < ").push_bind(id);
        }
        (TicketSort::Oldest, None) => {
            qb.push(" AND t.id > ").push_bind(id);
        }
        (TicketSort::Project, Some(project_id)) => {
            qb.push(" AND (p.name COLLATE NOCASE > (SELECT name FROM projects WHERE id = ")
                .push_bind(project_id)
                .push(") OR (t.project_id = ")
                .push_bind(project_id)
                .push(" AND t.id < ")
                .push_bind(id)
                .push("))");
        }
        _ => return Err(invalid()),
    }
    Ok(())
}

pub async fn get_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<Ticket>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;

    let sql = format!("{TICKET_SELECT} WHERE t.id = ?");
    let ticket = sqlx::query_as::<_, Ticket>(&sql)
        .bind(id)
        .fetch_optional(&state.read_db)
        .await?
        .ok_or(AppError::NotFound)?;

    require_project_role(&state.read_db, &user, ticket.project_id, Role::Viewer).await?;
    Ok(Json(ticket))
}

pub async fn create_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateTicketPayload>,
) -> Result<(StatusCode, Json<Ticket>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    // Strictly require explicit owner/editor membership even for superadmins.
    require_project_member_role(&state.read_db, &user, body.project_id, Role::Editor).await?;

    let meta = db::resolve_ticket_create_meta(&state.read_db, body.project_id, body.kind_id).await?;

    let name = trim_cap(body.name.as_deref().unwrap_or(&user.username), 100);
    let email = trim_cap(body.email.as_deref().unwrap_or(&user.email), 150);
    let title = trim_cap(&body.title, 160);
    if title.is_empty() {
        return Err(AppError::bad_request("title cannot be empty"));
    }
    let description = trim_cap(&body.description, 2000);
    let priority = body.priority.unwrap_or(TicketPriority::Normal);

    // Use INSERT ... RETURNING to avoid a post-write read round trip on read_db.
    let (id, created_at): (i64, String) = sqlx::query_as(
        "INSERT INTO tickets (project_id, kind_id, status_id, name, email, title, description, priority, priority_rank)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id, created_at",
    )
    .bind(body.project_id)
    .bind(body.kind_id)
    .bind(meta.status_id)
    .bind(&name)
    .bind(&email)
    .bind(&title)
    .bind(&description)
    .bind(priority)
    .bind(priority.rank())
    .fetch_one(&state.write_db)
    .await?;

    state.notifier.enqueue(TicketNotification {
        event: NotificationEvent::Created,
        project_id: body.project_id,
        project: meta.project_name.clone(),
        kind: meta.kind_name.clone(),
        status: meta.status_name.clone(),
        status_key: meta.status_key.clone(),
        old_status: None,
        priority,
        name: name.clone(),
        email: email.clone(),
        title: title.clone(),
        description: description.clone(),
        assignee_id: None,
        assignee_username: None,
        actor_user_id: None,
        comment_author: None,
    });

    let ticket = Ticket {
        id,
        project_id: body.project_id,
        project_name: meta.project_name,
        kind_id: body.kind_id,
        kind_name: meta.kind_name,
        kind_key: meta.kind_key,
        status_id: meta.status_id,
        status_name: meta.status_name,
        status_key: meta.status_key,
        name,
        email,
        title,
        description,
        priority,
        assignee_id: None,
        assignee_username: None,
        labels: String::new(),
        updated_at: created_at.clone(),
        created_at,
    };

    Ok((StatusCode::CREATED, Json(ticket)))
}

pub async fn update_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdatePayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;

    let cur = sqlx::query_as::<_, CurrentTicketMeta>(
        "SELECT t.project_id, p.name AS project_name,
                t.kind_id, k.name AS kind_name,
                t.status_id, s.name AS status_name,
                t.priority, t.assignee_id, u.username AS assignee_username,
                t.labels, t.name, t.email, t.title, t.description
         FROM tickets t
         JOIN projects p ON p.id = t.project_id
         JOIN kinds k ON k.id = t.kind_id
         JOIN statuses s ON s.id = t.status_id
         LEFT JOIN users u ON u.id = t.assignee_id
         WHERE t.id = ?",
    )
    .bind(id)
    .fetch_optional(&state.read_db)
    .await?
    .ok_or(AppError::NotFound)?;

    require_project_role(&state.read_db, &user, cur.project_id, Role::Editor).await?;

    let next_project_id = body.project_id.unwrap_or(cur.project_id);
    if next_project_id != cur.project_id {
        require_project_role(&state.read_db, &user, next_project_id, Role::Editor).await?;
    }

    let next_kind_id = body.kind_id.unwrap_or(cur.kind_id);
    let next_status_id = body.status_id.unwrap_or(cur.status_id);

    let mut next_project_name = None::<String>;
    let mut next_kind_name = None::<String>;
    let mut next_status_name = None::<String>;

    if body.project_id.is_some() || body.kind_id.is_some() {
        let (pname, kname) =
            db::resolve_project_and_kind(&state.read_db, next_project_id, next_kind_id).await?;
        next_project_name = Some(pname);
        next_kind_name = Some(kname);
    }
    if body.project_id.is_some() || body.status_id.is_some() {
        next_status_name =
            Some(db::resolve_project_status(&state.read_db, next_project_id, next_status_id).await?);
    }

    let (assignee_change, next_assignee_id, next_assignee_name) = if body.clear_assignee {
        (true, None, None)
    } else if let Some(aid) = body.assignee_id {
        let row: Option<(String,)> = sqlx::query_as(
            "SELECT u.username
             FROM users u
             JOIN project_members pm ON pm.user_id = u.id
             WHERE u.id = ? AND u.is_active = 1 AND pm.project_id = ?",
        )
        .bind(aid)
        .bind(next_project_id)
        .fetch_optional(&state.read_db)
        .await?;
        let Some((uname,)) = row else {
            return Err(AppError::bad_request(
                "assignee must be an active member of the project",
            ));
        };
        (true, Some(aid), Some(uname))
    } else {
        (false, cur.assignee_id, cur.assignee_username.clone())
    };

    let cleaned_labels = body.labels.as_deref().map(clean_labels);
    let cleaned_title = body.title.as_deref().map(|s| trim_cap(s, 160));
    if let Some(ref t) = cleaned_title {
        if t.is_empty() {
            return Err(AppError::bad_request("title cannot be empty"));
        }
    }
    let cleaned_description = body.description.as_deref().map(|s| trim_cap(s, 2000));

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let res = sqlx::query(
        "UPDATE tickets SET
            project_id = COALESCE(?, project_id),
            kind_id = COALESCE(?, kind_id),
            status_id = COALESCE(?, status_id),
            name = COALESCE(?, name),
            email = COALESCE(?, email),
            title = COALESCE(?, title),
            description = COALESCE(?, description),
            priority = COALESCE(?, priority),
            priority_rank = COALESCE(?, priority_rank),
            assignee_id = CASE WHEN ? THEN ? ELSE assignee_id END,
            labels = COALESCE(?, labels),
            updated_at = datetime('now')
         WHERE id = ?",
    )
    .bind(body.project_id)
    .bind(body.kind_id)
    .bind(body.status_id)
    .bind(body.name.as_deref().map(|s| trim_cap(s, 100)))
    .bind(body.email.as_deref().map(|s| trim_cap(s, 150)))
    .bind(cleaned_title.as_deref())
    .bind(cleaned_description.as_deref())
    .bind(body.priority)
    .bind(body.priority.map(TicketPriority::rank))
    .bind(i64::from(assignee_change))
    .bind(next_assignee_id)
    .bind(cleaned_labels.as_deref())
    .bind(id)
    .execute(&mut *tx)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let effective_project_name = next_project_name
        .clone()
        .unwrap_or_else(|| cur.project_name.clone());
    let effective_kind_name = next_kind_name
        .clone()
        .unwrap_or_else(|| cur.kind_name.clone());
    let effective_status_name = next_status_name
        .clone()
        .unwrap_or_else(|| cur.status_name.clone());
    let effective_priority = body.priority.unwrap_or(match cur.priority.as_str() {
        "high" => TicketPriority::High,
        "low" => TicketPriority::Low,
        _ => TicketPriority::Normal,
    });
    let effective_name = body
        .name
        .as_deref()
        .map(|s| trim_cap(s, 100))
        .unwrap_or_else(|| cur.name.clone());
    let effective_email = body
        .email
        .as_deref()
        .map(|s| trim_cap(s, 150))
        .unwrap_or_else(|| cur.email.clone());
    let effective_title = cleaned_title.clone().unwrap_or_else(|| cur.title.clone());
    let effective_description = cleaned_description
        .clone()
        .unwrap_or_else(|| cur.description.clone());
    let assigned_now =
        assignee_change && next_assignee_id != cur.assignee_id && next_assignee_id.is_some();
    let status_changed_now = next_status_id != cur.status_id;

    let mut changes: Vec<(&str, String, String)> = Vec::new();
    if let Some(pname) = next_project_name {
        if next_project_id != cur.project_id {
            changes.push(("project", cur.project_name.clone(), pname));
        }
    }
    if let Some(kname) = next_kind_name {
        if next_kind_id != cur.kind_id {
            changes.push(("kind", cur.kind_name.clone(), kname));
        }
    }
    if let Some(sname) = next_status_name {
        if next_status_id != cur.status_id {
            changes.push(("status", cur.status_name.clone(), sname));
        }
    }
    if let Some(p) = body.priority {
        if p.as_str() != cur.priority {
            changes.push(("priority", cur.priority.clone(), p.as_str().to_string()));
        }
    }
    if assignee_change && next_assignee_id != cur.assignee_id {
        changes.push((
            "assignee",
            cur.assignee_username.unwrap_or_else(|| "Unassigned".into()),
            next_assignee_name
                .clone()
                .unwrap_or_else(|| "Unassigned".into()),
        ));
    }
    if let Some(ref lbl) = cleaned_labels {
        if *lbl != cur.labels {
            changes.push((
                "labels",
                if cur.labels.is_empty() { "None".into() } else { cur.labels.clone() },
                if lbl.is_empty() { "None".into() } else { lbl.clone() },
            ));
        }
    }
    if let Some(ref ttl) = cleaned_title {
        if *ttl != cur.title {
            changes.push(("title", cur.title.clone(), ttl.clone()));
        }
    }
    if let Some(ref desc) = cleaned_description {
        if *desc != cur.description {
            changes.push(("description", "Updated".into(), "Edited".into()));
        }
    }

    for (field, old_val, new_val) in changes {
        sqlx::query(
            "INSERT INTO ticket_history (ticket_id, user_id, field, old_value, new_value)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(user.id)
        .bind(field)
        .bind(old_val)
        .bind(new_val)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    if assigned_now || status_changed_now {
        let status_key: String = sqlx::query_scalar("SELECT key FROM statuses WHERE id = ?")
            .bind(next_status_id)
            .fetch_optional(&state.read_db)
            .await?
            .unwrap_or_default();

        if assigned_now {
            state.notifier.enqueue(TicketNotification {
                event: NotificationEvent::Assigned,
                project_id: next_project_id,
                project: effective_project_name.clone(),
                kind: effective_kind_name.clone(),
                status: effective_status_name.clone(),
                status_key: status_key.clone(),
                old_status: None,
                priority: effective_priority,
                name: effective_name.clone(),
                email: effective_email.clone(),
                title: effective_title.clone(),
                description: effective_description.clone(),
                assignee_id: next_assignee_id,
                assignee_username: next_assignee_name.clone(),
                actor_user_id: Some(user.id),
                comment_author: None,
            });
        }
        if status_changed_now {
            state.notifier.enqueue(TicketNotification {
                event: NotificationEvent::StatusChanged,
                project_id: next_project_id,
                project: effective_project_name,
                kind: effective_kind_name,
                status: effective_status_name,
                status_key,
                old_status: Some(cur.status_name),
                priority: effective_priority,
                name: effective_name,
                email: effective_email,
                title: effective_title,
                description: effective_description,
                assignee_id: next_assignee_id,
                assignee_username: next_assignee_name,
                actor_user_id: Some(user.id),
                comment_author: None,
            });
        }
    }

    Ok(StatusCode::OK)
}

pub async fn delete_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;

    let cur = sqlx::query_as::<_, CurrentTicketMeta>(
        "SELECT t.project_id, p.name AS project_name,
                t.kind_id, k.name AS kind_name,
                t.status_id, s.name AS status_name,
                t.priority, t.assignee_id, u.username AS assignee_username,
                t.labels, t.name, t.email, t.title, t.description
         FROM tickets t
         JOIN projects p ON p.id = t.project_id
         JOIN kinds k ON k.id = t.kind_id
         JOIN statuses s ON s.id = t.status_id
         LEFT JOIN users u ON u.id = t.assignee_id
         WHERE t.id = ?",
    )
    .bind(id)
    .fetch_optional(&state.read_db)
    .await?
    .ok_or(AppError::NotFound)?;

    // Only project owners (or superadmin) can delete tickets; owners may delete regardless of status.
    require_project_role(&state.read_db, &user, cur.project_id, Role::Owner).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let res = sqlx::query("DELETE FROM tickets WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    tx.commit().await?;

    let priority = match cur.priority.as_str() {
        "high" => TicketPriority::High,
        "low" => TicketPriority::Low,
        _ => TicketPriority::Normal,
    };
    state.notifier.enqueue(TicketNotification {
        event: NotificationEvent::Deleted,
        project_id: cur.project_id,
        project: cur.project_name,
        kind: cur.kind_name,
        status: cur.status_name,
        status_key: "deleted".to_string(),
        old_status: None,
        priority,
        name: cur.name,
        email: cur.email,
        title: cur.title,
        description: cur.description,
        assignee_id: cur.assignee_id,
        assignee_username: cur.assignee_username,
        actor_user_id: Some(user.id),
        comment_author: None,
    });

    Ok(StatusCode::NO_CONTENT)
}
