use crate::{
    auth::unix_now,
    error::AppError,
    models::{
        Kind, KindRow, Project, ProjectRow, ProjectStatus, ProjectStatusInput, ProjectStatusRow,
        StatusRow,
    },
};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
    SqlitePool, Transaction,
};
use std::{
    collections::{HashMap, HashSet},
    str::FromStr,
    time::Duration,
};

#[derive(Clone)]
pub struct DbPools {
    pub write: SqlitePool,
    pub read: SqlitePool,
}

/// Initializes a single-writer pool (max=1) and a read-only pool (max=2 on 1-core,
/// max=4 on multi-core, override with `READ_DB_MAX_CONNECTIONS`) with `foreign_keys=ON` on both.
/// For `sqlite::memory:`, shares the single pool so tests see one database.
pub async fn init_pools(db_url: &str) -> DbPools {
    let is_memory = db_url.contains(":memory:");
    let default_read_conns: u32 = std::thread::available_parallelism()
        .map(|n| if n.get() >= 2 { 4 } else { 2 })
        .unwrap_or(2);
    let read_max_conns: u32 = std::env::var("READ_DB_MAX_CONNECTIONS")
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .map(|n| n.clamp(1, 8))
        .unwrap_or(default_read_conns);

    let write_opts = SqliteConnectOptions::from_str(db_url)
        .expect("Invalid DATABASE_URL")
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_secs(5))
        .pragma("cache_size", "-2000")
        .pragma("journal_size_limit", "4194304");

    let write = SqlitePoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_secs(5))
        .connect_with(write_opts)
        .await
        .expect("Failed to connect write SQLite pool");

    sqlx::migrate!("./migrations")
        .run(&write)
        .await
        .expect("Failed to run SQLite migrations");

    if is_memory {
        return DbPools {
            read: write.clone(),
            write,
        };
    }

    let read_opts = SqliteConnectOptions::from_str(db_url)
        .expect("Invalid DATABASE_URL")
        .read_only(true)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5))
        .pragma("cache_size", "-2000");

    let read = SqlitePoolOptions::new()
        .max_connections(read_max_conns)
        .acquire_timeout(Duration::from_secs(5))
        .connect_with(read_opts)
        .await
        .expect("Failed to connect read SQLite pool");

    DbPools { write, read }
}

/// Backwards-compatible helper used by standalone CLI binaries (`seed`, `create_admin`).
pub async fn init_db(db_url: &str) -> SqlitePool {
    init_pools(db_url).await.write
}

/// Opens a write transaction with `BEGIN IMMEDIATE` so write locks are acquired upfront.
pub async fn begin_immediate(
    pool: &SqlitePool,
) -> Result<Transaction<'_, sqlx::Sqlite>, sqlx::Error> {
    pool.begin_with("BEGIN IMMEDIATE").await
}

pub async fn prune_old_tickets(pool: &SqlitePool, retention_days: u32) -> Result<u64, sqlx::Error> {
    let cutoff = format!("-{retention_days} days");
    let res = sqlx::query("DELETE FROM tickets WHERE created_at < datetime('now', ?)")
        .bind(cutoff)
        .execute(pool)
        .await?;
    Ok(res.rows_affected())
}

pub async fn prune_expired_auth(
    pool: &SqlitePool,
    audit_retention_days: Option<u32>,
) -> Result<(), sqlx::Error> {
    let now = unix_now();
    sqlx::query("DELETE FROM sessions WHERE expires_at <= ?")
        .bind(now)
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM invitations WHERE accepted_at IS NOT NULL OR expires_at <= ?")
        .bind(now)
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM password_reset_tokens WHERE used_at IS NOT NULL OR expires_at <= ?")
        .bind(now)
        .execute(pool)
        .await?;
    if let Some(days) = audit_retention_days {
        let cutoff = now - i64::from(days) * 24 * 60 * 60;
        sqlx::query("DELETE FROM audit_events WHERE ts < ?")
            .bind(cutoff)
            .execute(pool)
            .await?;
    }
    Ok(())
}

/// Ensures removing/demoting/disabling/deleting `user_id` won't leave 0 active superadmins.
pub async fn check_not_last_active_superadmin<'e, E>(
    executor: E,
    user_id: i64,
) -> Result<(), AppError>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    let (other_active,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM users WHERE is_superadmin = 1 AND is_active = 1 AND id <> ?",
    )
    .bind(user_id)
    .fetch_one(executor)
    .await?;
    if other_active == 0 {
        return Err(AppError::conflict(
            "cannot remove, disable, or demote the last active superadmin",
        ));
    }
    Ok(())
}

/// Ensures disabling/deleting `user_id` won't leave any project it owns with 0 active owners.
pub async fn check_user_not_last_active_owner(
    tx: &mut Transaction<'_, sqlx::Sqlite>,
    user_id: i64,
) -> Result<(), AppError> {
    let stranded: Option<(String,)> = sqlx::query_as(
        "SELECT p.name
         FROM project_members pm
         JOIN projects p ON p.id = pm.project_id
         WHERE pm.user_id = ? AND pm.role = 'owner'
           AND NOT EXISTS (
             SELECT 1
             FROM project_members other
             JOIN users u ON u.id = other.user_id
             WHERE other.project_id = pm.project_id
               AND other.role = 'owner'
               AND u.is_active = 1
               AND other.user_id <> ?
           )
         LIMIT 1",
    )
    .bind(user_id)
    .bind(user_id)
    .fetch_optional(&mut **tx)
    .await?;

    if let Some((project_name,)) = stranded {
        return Err(AppError::conflict(format!(
            "cannot proceed: user is the last active owner of project '{project_name}'. Reassign ownership first."
        )));
    }
    Ok(())
}

/// Ensures removing/demoting `user_id` on `project_id` won't leave 0 active owners.
pub async fn check_project_not_last_active_owner<'e, E>(
    executor: E,
    project_id: i64,
    user_id: i64,
) -> Result<(), AppError>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    let (other_active,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*)
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ?
           AND pm.role = 'owner'
           AND u.is_active = 1
           AND pm.user_id <> ?",
    )
    .bind(project_id)
    .bind(user_id)
    .fetch_one(executor)
    .await?;

    if other_active == 0 {
        return Err(AppError::conflict(
            "project must have at least one active owner",
        ));
    }
    Ok(())
}

pub async fn fetch_project_row(
    pool: &SqlitePool,
    project_id: i64,
) -> Result<Option<ProjectRow>, sqlx::Error> {
    sqlx::query_as::<_, ProjectRow>("SELECT id, name, created_at FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(pool)
        .await
}

pub async fn list_kinds_for_project(
    pool: &SqlitePool,
    project_id: i64,
    effective: bool,
) -> Result<Vec<Kind>, sqlx::Error> {
    let rows = if !effective {
        sqlx::query_as::<_, KindRow>(
            "SELECT id, project_id, name, key, created_at FROM kinds WHERE project_id = ? ORDER BY id ASC",
        )
        .bind(project_id)
        .fetch_all(pool)
        .await?
    } else {
        sqlx::query_as::<_, KindRow>(
            "SELECT id, project_id, name, key, created_at
             FROM kinds
             WHERE project_id = ?
                OR (project_id IS NULL AND id IN (SELECT kind_id FROM project_global_kinds WHERE project_id = ?))
             ORDER BY id ASC",
        )
        .bind(project_id)
        .bind(project_id)
        .fetch_all(pool)
        .await?
    };

    Ok(rows.into_iter().map(Kind::from).collect())
}

pub async fn list_statuses_for_project(
    pool: &SqlitePool,
    project_id: i64,
    effective: bool,
) -> Result<Vec<ProjectStatus>, sqlx::Error> {
    let rows = if !effective {
        sqlx::query_as::<_, ProjectStatusRow>(
            "SELECT s.id, s.project_id, s.name, s.key, p.weight
             FROM project_statuses p
             JOIN statuses s ON s.id = p.status_id
             WHERE p.project_id = ? AND s.project_id = ?
             ORDER BY p.weight ASC, s.id ASC",
        )
        .bind(project_id)
        .bind(project_id)
        .fetch_all(pool)
        .await?
    } else {
        sqlx::query_as::<_, ProjectStatusRow>(
            "SELECT s.id, s.project_id, s.name, s.key, p.weight
             FROM project_statuses p
             JOIN statuses s ON s.id = p.status_id
             WHERE p.project_id = ?
             ORDER BY p.weight ASC, s.id ASC",
        )
        .bind(project_id)
        .fetch_all(pool)
        .await?
    };

    Ok(rows.into_iter().map(ProjectStatus::from).collect())
}

pub async fn fetch_project_with_kinds(
    pool: &SqlitePool,
    project_id: i64,
) -> Result<Option<Project>, AppError> {
    let Some(project) = fetch_project_row(pool, project_id).await? else {
        return Ok(None);
    };

    let selected_rows: Vec<(i64,)> = sqlx::query_as(
        "SELECT kind_id FROM project_global_kinds WHERE project_id = ? ORDER BY kind_id ASC",
    )
    .bind(project_id)
    .fetch_all(pool)
    .await?;
    let global_kind_ids: Vec<i64> = selected_rows.into_iter().map(|(id,)| id).collect();
    let kinds = list_kinds_for_project(pool, project_id, true).await?;
    let statuses = list_statuses_for_project(pool, project_id, true).await?;

    Ok(Some(Project {
        id: project.id,
        name: project.name,
        global_kind_ids,
        kinds,
        statuses,
        created_at: project.created_at,
    }))
}

pub async fn list_projects_with_kinds(
    pool: &SqlitePool,
    only_for_user_id: Option<i64>,
) -> Result<Vec<Project>, AppError> {
    let projects = match only_for_user_id {
        None => sqlx::query_as::<_, ProjectRow>(
            "SELECT id, name, created_at FROM projects ORDER BY name COLLATE NOCASE ASC, id ASC",
        )
        .fetch_all(pool)
        .await?,
        Some(user_id) => {
            sqlx::query_as::<_, ProjectRow>(
                "SELECT p.id, p.name, p.created_at
                 FROM projects p
                 JOIN project_members pm ON pm.project_id = p.id
                 WHERE pm.user_id = ?
                 ORDER BY p.name COLLATE NOCASE ASC, p.id ASC",
            )
            .bind(user_id)
            .fetch_all(pool)
            .await?
        }
    };

    let all_kinds = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds ORDER BY id ASC",
    )
    .fetch_all(pool)
    .await?;

    let links: Vec<(i64, i64)> =
        sqlx::query_as("SELECT project_id, kind_id FROM project_global_kinds ORDER BY kind_id ASC")
            .fetch_all(pool)
            .await?;

    let status_rows: Vec<(i64, i64, Option<i64>, String, String, i64)> = sqlx::query_as(
        "SELECT p.project_id, s.id, s.project_id, s.name, s.key, p.weight
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         ORDER BY p.weight ASC, s.id ASC",
    )
    .fetch_all(pool)
    .await?;

    let mut out = Vec::with_capacity(projects.len());
    for project in projects {
        let mut global_kind_ids = Vec::new();
        let mut selected = HashSet::new();
        for (p_id, k_id) in &links {
            if *p_id == project.id {
                global_kind_ids.push(*k_id);
                selected.insert(*k_id);
            }
        }
        let kinds = all_kinds
            .iter()
            .filter(|k| {
                k.project_id == Some(project.id)
                    || (k.project_id.is_none() && selected.contains(&k.id))
            })
            .cloned()
            .map(Kind::from)
            .collect();

        let statuses = status_rows
            .iter()
            .filter(|(p_id, _, _, _, _, _)| *p_id == project.id)
            .map(|(_, id, owner_id, name, key, weight)| {
                ProjectStatus::from(ProjectStatusRow {
                    id: *id,
                    project_id: *owner_id,
                    name: name.clone(),
                    key: key.clone(),
                    weight: *weight,
                })
            })
            .collect();

        out.push(Project {
            id: project.id,
            name: project.name,
            global_kind_ids,
            kinds,
            statuses,
            created_at: project.created_at,
        });
    }

    Ok(out)
}

/// Validates that `project_id` exists and `kind_id` is allowed for it, returning `(project_name, kind_name)`.
#[derive(Debug, Clone)]
pub struct TicketCreateMeta {
    pub project_name: String,
    pub kind_name: String,
    pub kind_key: String,
    pub status_id: i64,
    pub status_name: String,
    pub status_key: String,
}

/// Validates `(project_id, kind_id)` and resolves the project's default status in one pass,
/// returning all display names and keys so `create_ticket` avoids a post-write read round trip.
pub async fn resolve_ticket_create_meta(
    pool: &SqlitePool,
    project_id: i64,
    kind_id: i64,
) -> Result<TicketCreateMeta, AppError> {
    let project = fetch_project_row(pool, project_id)
        .await?
        .ok_or_else(|| AppError::bad_request("unknown project"))?;

    let kind = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds WHERE id = ?",
    )
    .bind(kind_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::bad_request("invalid kind for project"))?;

    let allowed = match kind.project_id {
        Some(owner) => owner == project.id,
        None => {
            let row: Option<(i64,)> = sqlx::query_as(
                "SELECT 1 FROM project_global_kinds WHERE project_id = ? AND kind_id = ?",
            )
            .bind(project.id)
            .bind(kind.id)
            .fetch_optional(pool)
            .await?;
            row.is_some()
        }
    };
    if !allowed {
        return Err(AppError::bad_request("kind is not enabled for project"));
    }

    let status: Option<(i64, String, String)> = sqlx::query_as(
        "SELECT s.id, s.name, s.key
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ?
         ORDER BY p.weight ASC, s.id ASC
         LIMIT 1",
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await?;

    let (status_id, status_name, status_key) =
        status.ok_or_else(|| AppError::bad_request("project has no enabled statuses"))?;

    Ok(TicketCreateMeta {
        project_name: project.name,
        kind_name: kind.name,
        kind_key: kind.key,
        status_id,
        status_name,
        status_key,
    })
}

pub async fn resolve_project_and_kind(
    pool: &SqlitePool,
    project_id: i64,
    kind_id: i64,
) -> Result<(String, String), AppError> {
    let project = fetch_project_row(pool, project_id)
        .await?
        .ok_or_else(|| AppError::bad_request("unknown project"))?;

    let kind = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds WHERE id = ?",
    )
    .bind(kind_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::bad_request("invalid kind for project"))?;

    let allowed = match kind.project_id {
        Some(owner) => owner == project.id,
        None => {
            let row: Option<(i64,)> = sqlx::query_as(
                "SELECT 1 FROM project_global_kinds WHERE project_id = ? AND kind_id = ?",
            )
            .bind(project.id)
            .bind(kind.id)
            .fetch_optional(pool)
            .await?;
            row.is_some()
        }
    };
    if !allowed {
        return Err(AppError::bad_request("invalid kind for project"));
    }

    Ok((project.name, kind.name))
}

/// Verifies `status_id` is enabled for `project_id`, returning its name.
pub async fn resolve_project_status(
    pool: &SqlitePool,
    project_id: i64,
    status_id: i64,
) -> Result<String, AppError> {
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ? AND p.status_id = ?",
    )
    .bind(project_id)
    .bind(status_id)
    .fetch_optional(pool)
    .await?;

    row.map(|(name,)| name)
        .ok_or_else(|| AppError::bad_request("status is not enabled for this project"))
}

/// Returns the project's default (lowest-weight) enabled status `(id, name)`.
pub async fn default_status_for_project(
    pool: &SqlitePool,
    project_id: i64,
) -> Result<(i64, String), AppError> {
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT s.id, s.name
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ?
         ORDER BY p.weight ASC, s.id ASC
         LIMIT 1",
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await?;

    row.ok_or_else(|| AppError::bad_request("project has no enabled statuses"))
}

/// Validates every ID in `ids` exists as a global kind (`project_id IS NULL`) and returns deduplicated IDs.
pub async fn validate_global_kind_ids<'e, E>(executor: E, ids: &[i64]) -> Result<Vec<i64>, AppError>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    let mut seen = HashSet::new();
    let unique: Vec<i64> = ids.iter().copied().filter(|id| seen.insert(*id)).collect();
    if unique.is_empty() {
        return Ok(unique);
    }

    let mut qb =
        sqlx::QueryBuilder::new("SELECT COUNT(*) FROM kinds WHERE project_id IS NULL AND id IN (");
    let mut sep = qb.separated(", ");
    for id in &unique {
        sep.push_bind(*id);
    }
    sep.push_unseparated(")");

    let (count,): (i64,) = qb.build_query_as().fetch_one(executor).await?;
    if count as usize != unique.len() {
        return Err(AppError::bad_request("invalid global kind id"));
    }

    Ok(unique)
}

/// Ensures no local kind on `project_id` collides by name or key with any selected global kind.
pub async fn check_no_kind_collision<'e, E>(
    executor: E,
    project_id: i64,
    global_ids: &[i64],
) -> Result<(), AppError>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    if global_ids.is_empty() {
        return Ok(());
    }
    let mut qb = sqlx::QueryBuilder::new(
        "SELECT g.name
         FROM kinds g
         JOIN kinds l ON l.project_id = ",
    );
    qb.push_bind(project_id);
    qb.push(" AND (l.name = g.name OR l.key = g.key) WHERE g.project_id IS NULL AND g.id IN (");
    let mut sep = qb.separated(", ");
    for id in global_ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(") LIMIT 1");
    let hit: Option<(String,)> = qb.build_query_as().fetch_optional(executor).await?;
    if let Some((name,)) = hit {
        return Err(AppError::conflict(format!(
            "kind '{name}' conflicts with an existing local kind name or key on this project"
        )));
    }
    Ok(())
}

fn format_names(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [only] => only.clone(),
        [first, second] => format!("{first} and {second}"),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// Validates enabled statuses for a project: >= 1, unique IDs, all exist and belong to global or `project_id`,
/// unique `name`/`key` across the project's enabled set, and unique `weight`.
pub async fn validate_project_statuses<'e, E>(
    executor: E,
    project_id: Option<i64>,
    inputs: &[ProjectStatusInput],
) -> Result<Vec<ProjectStatusInput>, AppError>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    if inputs.is_empty() {
        return Err(AppError::bad_request(
            "select at least 1 status for the project",
        ));
    }

    let mut seen_ids = HashSet::new();
    for item in inputs {
        if !seen_ids.insert(item.status_id) {
            return Err(AppError::bad_request("duplicate status id"));
        }
    }

    let mut qb = sqlx::QueryBuilder::new(
        "SELECT id, project_id, name, key, default_weight FROM statuses WHERE id IN (",
    );
    let mut sep = qb.separated(", ");
    for item in inputs {
        sep.push_bind(item.status_id);
    }
    sep.push_unseparated(")");
    let rows: Vec<StatusRow> = qb.build_query_as().fetch_all(executor).await?;

    if rows.len() != inputs.len() {
        return Err(AppError::bad_request("invalid status id"));
    }

    let mut seen_names = HashSet::new();
    let mut seen_keys = HashSet::new();
    let mut names_by_id = HashMap::new();

    for row in rows {
        let allowed = match (row.project_id, project_id) {
            (None, _) => true,
            (Some(owner), Some(target)) => owner == target,
            (Some(_), None) => false,
        };
        if !allowed {
            return Err(AppError::bad_request(
                "status does not belong to this project",
            ));
        }
        if !seen_names.insert(row.name.to_lowercase()) {
            return Err(AppError::conflict(format!(
                "duplicate status name '{}'",
                row.name
            )));
        }
        if !seen_keys.insert(row.key.to_lowercase()) {
            return Err(AppError::conflict(format!(
                "duplicate status key '{}'",
                row.key
            )));
        }
        names_by_id.insert(row.id, row.name);
    }

    let mut by_weight: HashMap<i64, Vec<String>> = HashMap::new();
    for item in inputs {
        if let Some(name) = names_by_id.get(&item.status_id) {
            by_weight.entry(item.weight).or_default().push(name.clone());
        }
    }

    for (weight, names) in by_weight {
        if names.len() > 1 {
            return Err(AppError::conflict(format!(
                "{} have the same weight ({weight}). Assign different weights to control their order.",
                format_names(&names)
            )));
        }
    }

    Ok(inputs.to_vec())
}

/// Total distinct kind rows linked to a project (selected globals + project-scoped).
pub async fn count_project_kinds<'e, E>(executor: E, project_id: i64) -> Result<i64, sqlx::Error>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    let (count,): (i64,) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM project_global_kinds WHERE project_id = ?)
              + (SELECT COUNT(*) FROM kinds WHERE project_id = ?)",
    )
    .bind(project_id)
    .bind(project_id)
    .fetch_one(executor)
    .await?;
    Ok(count)
}
