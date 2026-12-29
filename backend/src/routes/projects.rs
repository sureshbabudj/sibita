use crate::{
    audit::{self, AuditEntry, AuditOutcome},
    auth::{
        check_origin, request_id, require_auth, require_project_role, require_superadmin, Role,
    },
    db,
    error::AppError,
    models::{
        clean_key, trim_cap, CreateProjectPayload, LocalKindInput, LocalStatusInput, Project,
        ProjectStatus, ProjectStatusInput, UpdateProjectPayload, UpdateProjectStatusesPayload,
    },
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
};

#[derive(Debug, Serialize)]
pub struct ProjectMemberView {
    pub user_id: i64,
    pub email: String,
    pub username: String,
    pub is_active: bool,
    pub role: String,
}

#[derive(Debug, Deserialize)]
pub struct AddMemberPayload {
    pub email: String,
    pub role: Role,
}

#[derive(Debug, Deserialize)]
pub struct UpdateMemberRolePayload {
    pub role: Role,
}

fn clean_local_kinds(raw: &[LocalKindInput]) -> Result<Vec<(String, String)>, AppError> {
    let mut seen_names = HashSet::new();
    let mut seen_keys = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let name = trim_cap(&item.name, 40);
        if name.is_empty() {
            return Err(AppError::bad_request("kind name must not be empty"));
        }
        let key = clean_key(&item.key, 32)?;
        if !seen_names.insert(name.to_lowercase()) {
            return Err(AppError::conflict(format!("duplicate kind name '{name}'")));
        }
        if !seen_keys.insert(key.clone()) {
            return Err(AppError::conflict(format!("duplicate kind key '{key}'")));
        }
        out.push((name, key));
    }
    Ok(out)
}

fn clean_local_statuses(raw: &[LocalStatusInput]) -> Result<Vec<(String, String, i64)>, AppError> {
    let mut seen_names = HashSet::new();
    let mut seen_keys = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let name = trim_cap(&item.name, 40);
        if name.is_empty() {
            return Err(AppError::bad_request("status name must not be empty"));
        }
        let key = clean_key(&item.key, 32)?;
        if !seen_names.insert(name.to_lowercase()) {
            return Err(AppError::conflict(format!(
                "duplicate status name '{name}'"
            )));
        }
        if !seen_keys.insert(key.clone()) {
            return Err(AppError::conflict(format!("duplicate status key '{key}'")));
        }
        out.push((name, key, item.weight));
    }
    Ok(out)
}

async fn default_initial_statuses(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
) -> Result<Vec<ProjectStatusInput>, AppError> {
    let rows: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, default_weight FROM statuses WHERE project_id IS NULL AND id IN (1, 2, 4) ORDER BY default_weight ASC, id ASC",
    )
    .fetch_all(&mut **tx)
    .await?;
    if rows.is_empty() {
        return Err(AppError::bad_request(
            "select at least 1 status for the project",
        ));
    }
    Ok(rows
        .into_iter()
        .map(|(status_id, weight)| ProjectStatusInput { status_id, weight })
        .collect())
}

async fn replace_project_statuses(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    project_id: i64,
    inputs: &[ProjectStatusInput],
) -> Result<(), AppError> {
    let validated = db::validate_project_statuses(&mut **tx, Some(project_id), inputs).await?;

    let mut qb = sqlx::QueryBuilder::new("SELECT status_id FROM tickets WHERE project_id = ");
    qb.push_bind(project_id);
    qb.push(" AND status_id NOT IN (");
    let mut sep = qb.separated(", ");
    for item in &validated {
        sep.push_bind(item.status_id);
    }
    sep.push_unseparated(") LIMIT 1");
    let in_use: Option<(i64,)> = qb.build_query_as().fetch_optional(&mut **tx).await?;
    if in_use.is_some() {
        return Err(AppError::conflict(
            "cannot disable status that is assigned to existing tickets",
        ));
    }

    sqlx::query("DELETE FROM project_statuses WHERE project_id = ?")
        .bind(project_id)
        .execute(&mut **tx)
        .await?;

    for item in &validated {
        sqlx::query(
            "INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, ?)",
        )
        .bind(project_id)
        .bind(item.status_id)
        .bind(item.weight)
        .execute(&mut **tx)
        .await?;
    }

    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct ProjectCardsQuery {
    pub limit: Option<u32>,
    pub offset: Option<u32>,
    pub q: Option<String>,
    pub recent_ids: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProjectCardView {
    pub id: i64,
    pub name: String,
    pub created_at: String,
    pub kind_count: i64,
    pub status_count: i64,
    pub open_count: i64,
    pub done_count: i64,
    pub active_count: i64,
    pub new_count: i64,
    pub high_open_count: i64,
    pub total_tickets: i64,
    pub resolved_pct: i64,
    pub health: &'static str,
    pub member_count: i64,
    pub member_samples: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct PortfolioHealthView {
    pub total_projects: i64,
    pub on_track: i64,
    pub needs_triage: i64,
    pub high_priority: i64,
}

#[derive(Debug, Serialize)]
pub struct ProjectCardsResponse {
    pub items: Vec<ProjectCardView>,
    pub total: i64,
    pub has_more: bool,
    pub portfolio: PortfolioHealthView,
}

pub async fn list_projects(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<Project>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    let only_for = if user.is_superadmin {
        None
    } else {
        Some(user.id)
    };
    Ok(Json(
        db::list_projects_with_kinds(&state.read_db, only_for).await?,
    ))
}

/// Paginated project cards with aggregated ticket counts, health, and member samples.
/// Executes a fixed small number of batched SQL queries per page (no N+1 per project).
pub async fn list_project_cards(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<ProjectCardsQuery>,
) -> Result<Json<ProjectCardsResponse>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    let limit = query.limit.unwrap_or(10).clamp(1, 50) as usize;
    let offset = query.offset.unwrap_or(0) as usize;
    let search = query
        .q
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    let recent_rank: HashMap<i64, usize> = query
        .recent_ids
        .as_deref()
        .unwrap_or("")
        .split(',')
        .filter_map(|s| s.trim().parse::<i64>().ok())
        .filter(|id| *id > 0)
        .take(100)
        .enumerate()
        .map(|(idx, id)| (id, idx))
        .collect();

    // 1. Lightweight list of all accessible projects (id, name, created_at).
    let mut base_rows: Vec<(i64, String, String)> = if user.is_superadmin {
        sqlx::query_as("SELECT id, name, created_at FROM projects ORDER BY name COLLATE NOCASE ASC, id ASC")
            .fetch_all(&state.read_db)
            .await?
    } else {
        sqlx::query_as(
            "SELECT p.id, p.name, p.created_at
             FROM projects p
             JOIN project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = ?
             ORDER BY p.name COLLATE NOCASE ASC, p.id ASC",
        )
        .bind(user.id)
        .fetch_all(&state.read_db)
        .await?
    };

    // 2. Single GROUP BY portfolio health query across accessible projects.
    let portfolio_rows: Vec<(i64, i64, i64)> = if user.is_superadmin {
        sqlx::query_as(
            "SELECT t.project_id,
                    SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                                  AND lower(s.key) IN ('new', 'backlog', 'waitlist') THEN 1 ELSE 0 END),
                    SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                                  AND t.priority = 'high' THEN 1 ELSE 0 END)
             FROM tickets t
             JOIN statuses s ON s.id = t.status_id
             GROUP BY t.project_id",
        )
        .fetch_all(&state.read_db)
        .await?
    } else {
        sqlx::query_as(
            "SELECT t.project_id,
                    SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                                  AND lower(s.key) IN ('new', 'backlog', 'waitlist') THEN 1 ELSE 0 END),
                    SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                                  AND t.priority = 'high' THEN 1 ELSE 0 END)
             FROM tickets t
             JOIN statuses s ON s.id = t.status_id
             JOIN project_members pm ON pm.project_id = t.project_id
             WHERE pm.user_id = ?
             GROUP BY t.project_id",
        )
        .bind(user.id)
        .fetch_all(&state.read_db)
        .await?
    };
    let mut health_map: HashMap<i64, (i64, i64)> = HashMap::new();
    for (pid, newly, high_open) in portfolio_rows {
        health_map.insert(pid, (newly, high_open));
    }
    let mut on_track = 0i64;
    let mut needs_triage = 0i64;
    let mut high_priority = 0i64;
    for (pid, _, _) in &base_rows {
        let (newly, high_open) = health_map.get(pid).copied().unwrap_or((0, 0));
        if high_open > 0 {
            high_priority += 1;
        } else if newly > 0 {
            needs_triage += 1;
        } else {
            on_track += 1;
        }
    }
    let portfolio = PortfolioHealthView {
        total_projects: base_rows.len() as i64,
        on_track,
        needs_triage,
        high_priority,
    };

    // Apply search filter & most-recently-used ordering before slicing the page.
    if let Some(ref q) = search {
        base_rows.retain(|(id, name, _)| {
            name.to_lowercase().contains(q) || id.to_string().contains(q)
        });
    }
    if !recent_rank.is_empty() {
        base_rows.sort_by(|a, b| match (recent_rank.get(&a.0), recent_rank.get(&b.0)) {
            (Some(ra), Some(rb)) => ra.cmp(rb),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => std::cmp::Ordering::Equal,
        });
    }

    let total = base_rows.len() as i64;
    let page_rows: Vec<(i64, String, String)> = base_rows
        .into_iter()
        .skip(offset)
        .take(limit)
        .collect();
    let has_more = (offset + page_rows.len()) < total as usize;

    if page_rows.is_empty() {
        return Ok(Json(ProjectCardsResponse {
            items: Vec::new(),
            total,
            has_more,
            portfolio,
        }));
    }

    let ids: Vec<i64> = page_rows.iter().map(|r| r.0).collect();

    // 3. Ticket breakdown for ONLY the current page (<= 10 projects).
    let mut ticket_qb = sqlx::QueryBuilder::new(
        "SELECT t.project_id,
                COUNT(*),
                SUM(CASE WHEN lower(s.key) IN ('done', 'resolved') THEN 1 ELSE 0 END),
                SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                              AND lower(s.key) NOT IN ('new', 'backlog', 'waitlist') THEN 1 ELSE 0 END),
                SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                              AND lower(s.key) IN ('new', 'backlog', 'waitlist') THEN 1 ELSE 0 END),
                SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled') THEN 1 ELSE 0 END),
                SUM(CASE WHEN lower(s.key) NOT IN ('done', 'resolved', 'rejected', 'canceled', 'cancelled')
                              AND t.priority = 'high' THEN 1 ELSE 0 END)
         FROM tickets t
         JOIN statuses s ON s.id = t.status_id
         WHERE t.project_id IN (",
    );
    let mut sep = ticket_qb.separated(", ");
    for id in &ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(") GROUP BY t.project_id");
    let ticket_rows: Vec<(i64, i64, i64, i64, i64, i64, i64)> = ticket_qb
        .build_query_as()
        .fetch_all(&state.read_db)
        .await?;
    let mut ticket_map: HashMap<i64, (i64, i64, i64, i64, i64, i64)> = HashMap::new();
    for (pid, tot, done, active, newly, open, high_open) in ticket_rows {
        ticket_map.insert(pid, (tot, done, active, newly, open, high_open));
    }

    // 4. Member counts + up to 2 sample usernames for ONLY the current page.
    let mut mc_qb = sqlx::QueryBuilder::new(
        "SELECT pm.project_id, COUNT(*)
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id AND u.is_active = 1
         WHERE pm.project_id IN (",
    );
    let mut sep = mc_qb.separated(", ");
    for id in &ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(") GROUP BY pm.project_id");
    let mc_rows: Vec<(i64, i64)> = mc_qb.build_query_as().fetch_all(&state.read_db).await?;
    let member_counts: HashMap<i64, i64> = mc_rows.into_iter().collect();

    let mut ms_qb = sqlx::QueryBuilder::new(
        "SELECT project_id, username FROM (
            SELECT pm.project_id, u.username,
                   ROW_NUMBER() OVER (PARTITION BY pm.project_id ORDER BY u.username COLLATE NOCASE ASC) AS rn
            FROM project_members pm
            JOIN users u ON u.id = pm.user_id AND u.is_active = 1
            WHERE pm.project_id IN (",
    );
    let mut sep = ms_qb.separated(", ");
    for id in &ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(")) WHERE rn <= 2 ORDER BY project_id ASC, rn ASC");
    let ms_rows: Vec<(i64, String)> = ms_qb.build_query_as().fetch_all(&state.read_db).await?;
    let mut member_samples: HashMap<i64, Vec<String>> = HashMap::new();
    for (pid, uname) in ms_rows {
        member_samples.entry(pid).or_default().push(uname);
    }

    // 5. Status & Kind counts for ONLY the current page.
    let mut st_qb = sqlx::QueryBuilder::new(
        "SELECT project_id, COUNT(*) FROM project_statuses WHERE project_id IN (",
    );
    let mut sep = st_qb.separated(", ");
    for id in &ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(") GROUP BY project_id");
    let status_counts: HashMap<i64, i64> = st_qb
        .build_query_as()
        .fetch_all(&state.read_db)
        .await?
        .into_iter()
        .collect();

    let mut gk_qb = sqlx::QueryBuilder::new(
        "SELECT project_id, COUNT(*) FROM project_global_kinds WHERE project_id IN (",
    );
    let mut sep = gk_qb.separated(", ");
    for id in &ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(") GROUP BY project_id");
    let gk_counts: HashMap<i64, i64> = gk_qb
        .build_query_as()
        .fetch_all(&state.read_db)
        .await?
        .into_iter()
        .collect();

    let mut lk_qb = sqlx::QueryBuilder::new(
        "SELECT project_id, COUNT(*) FROM kinds WHERE project_id IN (",
    );
    let mut sep = lk_qb.separated(", ");
    for id in &ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(") GROUP BY project_id");
    let lk_counts: HashMap<i64, i64> = lk_qb
        .build_query_as()
        .fetch_all(&state.read_db)
        .await?
        .into_iter()
        .collect();

    let items = page_rows
        .into_iter()
        .map(|(id, name, created_at)| {
            let (total_tickets, done_count, active_count, new_count, open_count, high_open_count) =
                ticket_map.get(&id).copied().unwrap_or((0, 0, 0, 0, 0, 0));
            let resolved_pct = if total_tickets == 0 {
                0
            } else {
                ((done_count as f64 / total_tickets as f64) * 100.0).round() as i64
            };
            let health = if high_open_count > 0 {
                "high"
            } else if new_count > 0 {
                "triage"
            } else {
                "on_track"
            };
            let kind_count =
                gk_counts.get(&id).copied().unwrap_or(0) + lk_counts.get(&id).copied().unwrap_or(0);
            let status_count = status_counts.get(&id).copied().unwrap_or(0);
            ProjectCardView {
                id,
                name,
                created_at,
                kind_count,
                status_count,
                open_count,
                done_count,
                active_count,
                new_count,
                high_open_count,
                total_tickets,
                resolved_pct,
                health,
                member_count: member_counts.get(&id).copied().unwrap_or(0),
                member_samples: member_samples.remove(&id).unwrap_or_default(),
            }
        })
        .collect();

    Ok(Json(ProjectCardsResponse {
        items,
        total,
        has_more,
        portfolio,
    }))
}

pub async fn get_project(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<Project>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, id, Role::Viewer).await?;
    let project = db::fetch_project_with_kinds(&state.read_db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(project))
}

pub async fn update_project_statuses(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateProjectStatusesPayload>,
) -> Result<Json<Vec<ProjectStatus>>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, id, Role::Owner).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    replace_project_statuses(&mut tx, id, &body.statuses).await?;
    tx.commit().await?;

    Ok(Json(
        db::list_statuses_for_project(&state.read_db, id, true).await?,
    ))
}

pub async fn create_project(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateProjectPayload>,
) -> Result<(StatusCode, Json<Project>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;

    let name = trim_cap(&body.name, 64);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }

    let local_kinds = clean_local_kinds(&body.local_kinds)?;
    let local_statuses = clean_local_statuses(&body.local_statuses)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let global_ids = db::validate_global_kind_ids(&mut *tx, &body.global_kind_ids).await?;

    if global_ids.is_empty() && local_kinds.is_empty() {
        return Err(AppError::bad_request(
            "select at least 1 global kind or add a project-specific kind",
        ));
    }

    let mut status_inputs = match body.statuses {
        Some(list) => list,
        None if local_statuses.is_empty() => default_initial_statuses(&mut tx).await?,
        None => Vec::new(),
    };

    let id = sqlx::query("INSERT INTO projects (name) VALUES (?)")
        .bind(&name)
        .execute(&mut *tx)
        .await?
        .last_insert_rowid();

    // Assign the creating superadmin as the initial active owner so the owner invariant holds from creation.
    sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'owner')")
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await?;

    for kind_id in &global_ids {
        sqlx::query("INSERT INTO project_global_kinds (project_id, kind_id) VALUES (?, ?)")
            .bind(id)
            .bind(*kind_id)
            .execute(&mut *tx)
            .await?;
    }

    for (kind_name, kind_key) in &local_kinds {
        sqlx::query("INSERT INTO kinds (project_id, name, key) VALUES (?, ?, ?)")
            .bind(id)
            .bind(kind_name)
            .bind(kind_key)
            .execute(&mut *tx)
            .await?;
    }
    db::check_no_kind_collision(&mut *tx, id, &global_ids).await?;

    for (s_name, s_key, s_weight) in &local_statuses {
        let status_id = sqlx::query(
            "INSERT INTO statuses (project_id, name, key, default_weight) VALUES (?, ?, ?, ?)",
        )
        .bind(id)
        .bind(s_name)
        .bind(s_key)
        .bind(*s_weight)
        .execute(&mut *tx)
        .await?
        .last_insert_rowid();
        status_inputs.push(ProjectStatusInput {
            status_id,
            weight: *s_weight,
        });
    }

    let validated_statuses =
        db::validate_project_statuses(&mut *tx, Some(id), &status_inputs).await?;
    for s in &validated_statuses {
        sqlx::query(
            "INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, ?)",
        )
        .bind(id)
        .bind(s.status_id)
        .bind(s.weight)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    let project = db::fetch_project_with_kinds(&state.read_db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok((StatusCode::CREATED, Json(project)))
}

pub async fn update_project(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateProjectPayload>,
) -> Result<Json<Project>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, id, Role::Owner).await?;

    let name = body.name.map(|s| trim_cap(&s, 64));
    if name.as_deref() == Some("") {
        return Err(AppError::bad_request("name must not be empty"));
    }

    let mut tx = db::begin_immediate(&state.write_db).await?;

    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    if let Some(new_name) = &name {
        sqlx::query("UPDATE projects SET name = ? WHERE id = ?")
            .bind(new_name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    if let Some(raw_global_ids) = &body.global_kind_ids {
        let global_ids = db::validate_global_kind_ids(&mut *tx, raw_global_ids).await?;
        let (local_count,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM kinds WHERE project_id = ?")
                .bind(id)
                .fetch_one(&mut *tx)
                .await?;

        if global_ids.is_empty() && local_count == 0 {
            return Err(AppError::bad_request("project must have at least 1 kind"));
        }

        db::check_no_kind_collision(&mut *tx, id, &global_ids).await?;

        let in_use: Option<(i64,)> = if global_ids.is_empty() {
            sqlx::query_as(
                "SELECT t.kind_id
                 FROM tickets t
                 JOIN kinds k ON k.id = t.kind_id
                 WHERE t.project_id = ? AND k.project_id IS NULL
                 LIMIT 1",
            )
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
        } else {
            let mut qb = sqlx::QueryBuilder::new(
                "SELECT t.kind_id
                 FROM tickets t
                 JOIN kinds k ON k.id = t.kind_id
                 WHERE t.project_id = ",
            );
            qb.push_bind(id);
            qb.push(" AND k.project_id IS NULL AND t.kind_id NOT IN (");
            let mut sep = qb.separated(", ");
            for gid in &global_ids {
                sep.push_bind(*gid);
            }
            sep.push_unseparated(") LIMIT 1");
            qb.build_query_as().fetch_optional(&mut *tx).await?
        };
        if in_use.is_some() {
            return Err(AppError::conflict(
                "cannot remove kind that is assigned to existing tickets",
            ));
        }

        sqlx::query("DELETE FROM project_global_kinds WHERE project_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        for kind_id in &global_ids {
            sqlx::query("INSERT INTO project_global_kinds (project_id, kind_id) VALUES (?, ?)")
                .bind(id)
                .bind(*kind_id)
                .execute(&mut *tx)
                .await?;
        }
    }

    if let Some(status_inputs) = &body.statuses {
        replace_project_statuses(&mut tx, id, status_inputs).await?;
    }

    tx.commit().await?;

    let project = db::fetch_project_with_kinds(&state.read_db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(project))
}

pub async fn delete_project(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let has_ticket: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE project_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if has_ticket.is_some() {
        return Err(AppError::conflict(
            "cannot delete project while tickets exist",
        ));
    }

    sqlx::query("DELETE FROM projects WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(serde::Deserialize)]
pub struct MemberSearchParams {
    pub q: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(serde::Serialize)]
pub struct MemberSearchItem {
    pub user_id: i64,
    pub username: String,
    pub email: String,
}

#[derive(serde::Serialize)]
pub struct MemberSearchPage {
    pub items: Vec<MemberSearchItem>,
    pub total: i64,
    pub has_more: bool,
}

pub async fn search_project_members(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Query(params): Query<MemberSearchParams>,
) -> Result<Json<MemberSearchPage>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;

    let q = params.q.unwrap_or_default();
    let trimmed = q.trim();
    if trimmed.chars().count() < 2 {
        return Ok(Json(MemberSearchPage {
            items: Vec::new(),
            total: 0,
            has_more: false,
        }));
    }

    let limit = params.limit.unwrap_or(10).clamp(1, 50);
    let offset = params.offset.unwrap_or(0).max(0);
    let escaped = trimmed
        .to_ascii_lowercase()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let pattern = format!("%{escaped}%");

    let (total,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*)
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ? AND u.is_active = 1
           AND (LOWER(u.username) LIKE ? ESCAPE '\\' OR LOWER(u.email) LIKE ? ESCAPE '\\')",
    )
    .bind(project_id)
    .bind(&pattern)
    .bind(&pattern)
    .fetch_one(&state.read_db)
    .await?;

    let rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT u.id, u.username, u.email
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ? AND u.is_active = 1
           AND (LOWER(u.username) LIKE ? ESCAPE '\\' OR LOWER(u.email) LIKE ? ESCAPE '\\')
         ORDER BY u.username COLLATE NOCASE ASC, u.id ASC
         LIMIT ? OFFSET ?",
    )
    .bind(project_id)
    .bind(&pattern)
    .bind(&pattern)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.read_db)
    .await?;

    let items: Vec<MemberSearchItem> = rows
        .into_iter()
        .map(|(user_id, username, email)| MemberSearchItem {
            user_id,
            username,
            email,
        })
        .collect();
    let has_more = offset + (items.len() as i64) < total;

    Ok(Json(MemberSearchPage {
        items,
        total,
        has_more,
    }))
}

pub async fn list_project_members(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
) -> Result<Json<Vec<ProjectMemberView>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;

    let rows: Vec<(i64, String, String, i64, String)> = sqlx::query_as(
        "SELECT u.id, u.email, u.username, u.is_active, pm.role
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ?
         ORDER BY u.email COLLATE NOCASE ASC",
    )
    .bind(project_id)
    .fetch_all(&state.read_db)
    .await?;

    Ok(Json(
        rows.into_iter()
            .map(
                |(user_id, email, username, is_active, role)| ProjectMemberView {
                    user_id,
                    email,
                    username,
                    is_active: is_active == 1,
                    role,
                },
            )
            .collect(),
    ))
}

pub async fn add_project_member(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Json(body): Json<AddMemberPayload>,
) -> Result<(StatusCode, Json<ProjectMemberView>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &actor, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);
    let email = crate::auth::canonical_email(&body.email)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let project_exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(&mut *tx)
        .await?;
    if project_exists.is_none() {
        return Err(AppError::NotFound);
    }

    let target: Option<(i64, String, String, i64)> =
        sqlx::query_as("SELECT id, email, username, is_active FROM users WHERE email = ?")
            .bind(&email)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((target_id, target_email, target_username, is_active)) = target else {
        return Err(AppError::NotFound);
    };
    if is_active != 1 {
        return Err(AppError::conflict(
            "cannot assign a disabled user to a project",
        ));
    }

    let existing: Option<(String,)> =
        sqlx::query_as("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?")
            .bind(project_id)
            .bind(target_id)
            .fetch_optional(&mut *tx)
            .await?;
    if existing.is_some() {
        return Err(AppError::conflict(
            "user is already a member of this project",
        ));
    }

    sqlx::query("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)")
        .bind(project_id)
        .bind(target_id)
        .bind(body.role.as_str())
        .execute(&mut *tx)
        .await?;

    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_id),
            project_id: Some(project_id),
            action: "member.add",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "role": body.role.as_str() })),
        },
    )
    .await?;
    tx.commit().await?;

    Ok((
        StatusCode::CREATED,
        Json(ProjectMemberView {
            user_id: target_id,
            email: target_email,
            username: target_username,
            is_active: true,
            role: body.role.as_str().into(),
        }),
    ))
}

pub async fn update_project_member_role(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, target_user_id)): Path<(i64, i64)>,
    Json(body): Json<UpdateMemberRolePayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &actor, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let current: Option<(String,)> =
        sqlx::query_as("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?")
            .bind(project_id)
            .bind(target_user_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((cur_role,)) = current else {
        return Err(AppError::NotFound);
    };

    if cur_role == "owner" && body.role != Role::Owner {
        if let Err(err) =
            db::check_project_not_last_active_owner(&mut *tx, project_id, target_user_id).await
        {
            drop(tx);
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(actor.id),
                    target_user_id: Some(target_user_id),
                    project_id: Some(project_id),
                    action: "role.change",
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "last_active_owner" })),
                },
            )
            .await;
            return Err(err);
        }
    }

    sqlx::query("UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?")
        .bind(body.role.as_str())
        .bind(project_id)
        .bind(target_user_id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_user_id),
            project_id: Some(project_id),
            action: "role.change",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: Some(serde_json::json!({ "from": cur_role, "to": body.role.as_str() })),
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_project_member(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, target_user_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let actor = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &actor, project_id, Role::Owner).await?;
    let req_id = request_id(&headers);

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let current: Option<(String,)> =
        sqlx::query_as("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?")
            .bind(project_id)
            .bind(target_user_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((cur_role,)) = current else {
        return Err(AppError::NotFound);
    };

    if cur_role == "owner" {
        if let Err(err) =
            db::check_project_not_last_active_owner(&mut *tx, project_id, target_user_id).await
        {
            drop(tx);
            audit::record_denied(
                &state.write_db,
                AuditEntry {
                    actor_user_id: Some(actor.id),
                    target_user_id: Some(target_user_id),
                    project_id: Some(project_id),
                    action: "member.remove",
                    outcome: AuditOutcome::Denied,
                    request_id: Some(&req_id),
                    detail: Some(serde_json::json!({ "reason": "last_active_owner" })),
                },
            )
            .await;
            return Err(err);
        }
    }

    sqlx::query("DELETE FROM project_members WHERE project_id = ? AND user_id = ?")
        .bind(project_id)
        .bind(target_user_id)
        .execute(&mut *tx)
        .await?;
    audit::record(
        &mut *tx,
        AuditEntry {
            actor_user_id: Some(actor.id),
            target_user_id: Some(target_user_id),
            project_id: Some(project_id),
            action: "member.remove",
            outcome: AuditOutcome::Allowed,
            request_id: Some(&req_id),
            detail: None,
        },
    )
    .await?;
    tx.commit().await?;

    Ok(StatusCode::NO_CONTENT)
}
