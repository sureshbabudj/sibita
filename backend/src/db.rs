use crate::{
    error::AppError,
    models::{App, AppRow, Kind, KindRow},
};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
    SqlitePool,
};
use std::{collections::HashSet, str::FromStr, time::Duration};

pub async fn init_db(db_url: &str) -> SqlitePool {
    // Applied per connection so every pool worker gets WAL, FKs, cache cap, and busy_timeout.
    let opts = SqliteConnectOptions::from_str(db_url)
        .expect("Invalid DATABASE_URL")
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_secs(5))
        .pragma("cache_size", "-2000") // ~2 MB per conn x 2 conns = ~4 MB max
        .pragma("journal_size_limit", "4194304"); // Cap WAL growth at 4 MB

    let pool = SqlitePoolOptions::new()
        .max_connections(2)
        .acquire_timeout(Duration::from_secs(5))
        .connect_with(opts)
        .await
        .expect("Failed to connect to SQLite");

    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("Failed to run SQLite migrations");

    pool
}

pub async fn prune_old_tickets(pool: &SqlitePool, retention_days: u32) -> Result<u64, sqlx::Error> {
    let cutoff = format!("-{retention_days} days");
    let res = sqlx::query("DELETE FROM tickets WHERE created_at < datetime('now', ?)")
        .bind(cutoff)
        .execute(pool)
        .await?;
    Ok(res.rows_affected())
}

pub async fn fetch_app_row(pool: &SqlitePool, app_id: i64) -> Result<Option<AppRow>, sqlx::Error> {
    sqlx::query_as::<_, AppRow>("SELECT id, name, created_at FROM apps WHERE id = ?")
        .bind(app_id)
        .fetch_optional(pool)
        .await
}

fn resolve_kinds_for_app(
    app_id: i64,
    all_kinds: &[KindRow],
    selected_global_ids: &HashSet<i64>,
) -> Vec<Kind> {
    let mut app_kinds = Vec::new();
    let mut overridden = HashSet::new();
    for k in all_kinds.iter().filter(|k| k.app_id == Some(app_id)) {
        overridden.insert(k.name.to_lowercase());
        app_kinds.push(Kind::from(k.clone()));
    }

    let mut kinds = Vec::new();
    for k in all_kinds
        .iter()
        .filter(|k| k.app_id.is_none() && selected_global_ids.contains(&k.id))
    {
        if !overridden.contains(&k.name.to_lowercase()) {
            kinds.push(Kind::from(k.clone()));
        }
    }
    kinds.extend(app_kinds);
    kinds.sort_by_key(|k| k.id);
    kinds
}

pub async fn list_kinds_for_app(
    pool: &SqlitePool,
    app_id: i64,
    effective: bool,
) -> Result<Vec<Kind>, sqlx::Error> {
    if !effective {
        let rows = sqlx::query_as::<_, KindRow>(
            "SELECT id, app_id, name, created_at FROM kinds WHERE app_id = ? ORDER BY id ASC",
        )
        .bind(app_id)
        .fetch_all(pool)
        .await?;
        return Ok(rows.into_iter().map(Kind::from).collect());
    }

    let all_kinds = sqlx::query_as::<_, KindRow>(
        "SELECT id, app_id, name, created_at
         FROM kinds
         WHERE app_id = ?
            OR (app_id IS NULL AND id IN (SELECT kind_id FROM app_global_kinds WHERE app_id = ?))
         ORDER BY id ASC",
    )
    .bind(app_id)
    .bind(app_id)
    .fetch_all(pool)
    .await?;

    let selected: HashSet<i64> = all_kinds
        .iter()
        .filter(|k| k.app_id.is_none())
        .map(|k| k.id)
        .collect();

    Ok(resolve_kinds_for_app(app_id, &all_kinds, &selected))
}

pub async fn fetch_app_with_kinds(pool: &SqlitePool, app_id: i64) -> Result<Option<App>, AppError> {
    let Some(app) = fetch_app_row(pool, app_id).await? else {
        return Ok(None);
    };

    let selected_rows: Vec<(i64,)> = sqlx::query_as(
        "SELECT kind_id FROM app_global_kinds WHERE app_id = ? ORDER BY kind_id ASC",
    )
    .bind(app_id)
    .fetch_all(pool)
    .await?;
    let global_kind_ids: Vec<i64> = selected_rows.into_iter().map(|(id,)| id).collect();
    let kinds = list_kinds_for_app(pool, app_id, true).await?;

    Ok(Some(App {
        id: app.id,
        name: app.name,
        global_kind_ids,
        kinds,
        created_at: app.created_at,
    }))
}

pub async fn list_apps_with_kinds(pool: &SqlitePool) -> Result<Vec<App>, AppError> {
    let apps = sqlx::query_as::<_, AppRow>(
        "SELECT id, name, created_at FROM apps ORDER BY name COLLATE NOCASE ASC, id ASC",
    )
    .fetch_all(pool)
    .await?;

    let all_kinds = sqlx::query_as::<_, KindRow>(
        "SELECT id, app_id, name, created_at FROM kinds ORDER BY id ASC",
    )
    .fetch_all(pool)
    .await?;

    let links: Vec<(i64, i64)> =
        sqlx::query_as("SELECT app_id, kind_id FROM app_global_kinds ORDER BY kind_id ASC")
            .fetch_all(pool)
            .await?;

    let mut out = Vec::with_capacity(apps.len());
    for app in apps {
        let mut global_kind_ids = Vec::new();
        let mut selected = HashSet::new();
        for (a_id, k_id) in &links {
            if *a_id == app.id {
                global_kind_ids.push(*k_id);
                selected.insert(*k_id);
            }
        }
        let kinds = resolve_kinds_for_app(app.id, &all_kinds, &selected);
        out.push(App {
            id: app.id,
            name: app.name,
            global_kind_ids,
            kinds,
            created_at: app.created_at,
        });
    }

    Ok(out)
}

/// Validates that `app_id` exists and `kind_id` is allowed for it, returning `(app_name, kind_name)`.
pub async fn resolve_app_and_kind(
    pool: &SqlitePool,
    app_id: i64,
    kind_id: i64,
) -> Result<(String, String), AppError> {
    let app = fetch_app_row(pool, app_id)
        .await?
        .ok_or(AppError::BadRequest("unknown app"))?;

    let kind =
        sqlx::query_as::<_, KindRow>("SELECT id, app_id, name, created_at FROM kinds WHERE id = ?")
            .bind(kind_id)
            .fetch_optional(pool)
            .await?
            .ok_or(AppError::BadRequest("invalid kind for app"))?;

    let allowed = match kind.app_id {
        Some(owner) => owner == app.id,
        None => {
            let row: Option<(i64,)> =
                sqlx::query_as("SELECT 1 FROM app_global_kinds WHERE app_id = ? AND kind_id = ?")
                    .bind(app.id)
                    .bind(kind.id)
                    .fetch_optional(pool)
                    .await?;
            row.is_some()
        }
    };
    if !allowed {
        return Err(AppError::BadRequest("invalid kind for app"));
    }

    Ok((app.name, kind.name))
}

/// Verifies every ID in `ids` exists as a global kind (`app_id IS NULL`) and returns deduplicated IDs.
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
        sqlx::QueryBuilder::new("SELECT COUNT(*) FROM kinds WHERE app_id IS NULL AND id IN (");
    let mut sep = qb.separated(", ");
    for id in &unique {
        sep.push_bind(*id);
    }
    sep.push_unseparated(")");

    let (count,): (i64,) = qb.build_query_as().fetch_one(executor).await?;
    if count as usize != unique.len() {
        return Err(AppError::BadRequest("invalid global kind id"));
    }

    Ok(unique)
}

/// Total distinct kind rows linked to an app (selected globals + app-scoped).
pub async fn count_app_kinds<'e, E>(executor: E, app_id: i64) -> Result<i64, sqlx::Error>
where
    E: sqlx::Executor<'e, Database = sqlx::Sqlite>,
{
    let (count,): (i64,) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM app_global_kinds WHERE app_id = ?)
              + (SELECT COUNT(*) FROM kinds WHERE app_id = ?)",
    )
    .bind(app_id)
    .bind(app_id)
    .fetch_one(executor)
    .await?;
    Ok(count)
}
