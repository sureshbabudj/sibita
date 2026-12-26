use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{
        clean_key, trim_cap, App, AppStatus, AppStatusInput, CreateAppPayload, LocalKindInput,
        LocalStatusInput, UpdateAppPayload, UpdateAppStatusesPayload,
    },
    AppState,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use std::{collections::HashSet, sync::Arc};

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
) -> Result<Vec<AppStatusInput>, AppError> {
    let rows: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, default_weight FROM statuses WHERE app_id IS NULL AND id IN (1, 2, 4) ORDER BY default_weight ASC, id ASC",
    )
    .fetch_all(&mut **tx)
    .await?;
    if rows.is_empty() {
        return Err(AppError::bad_request(
            "select at least 1 status for the app",
        ));
    }
    Ok(rows
        .into_iter()
        .map(|(status_id, weight)| AppStatusInput { status_id, weight })
        .collect())
}

async fn replace_app_statuses(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    app_id: i64,
    inputs: &[AppStatusInput],
) -> Result<(), AppError> {
    let validated = db::validate_app_statuses(&mut **tx, Some(app_id), inputs).await?;

    // Prevent disabling any status that still has tickets on this app.
    let mut qb = sqlx::QueryBuilder::new("SELECT status_id FROM tickets WHERE app_id = ");
    qb.push_bind(app_id);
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

    sqlx::query("DELETE FROM app_statuses WHERE app_id = ?")
        .bind(app_id)
        .execute(&mut **tx)
        .await?;

    for item in &validated {
        sqlx::query("INSERT INTO app_statuses (app_id, status_id, weight) VALUES (?, ?, ?)")
            .bind(app_id)
            .bind(item.status_id)
            .bind(item.weight)
            .execute(&mut **tx)
            .await?;
    }

    Ok(())
}

pub async fn list_apps(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<App>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    Ok(Json(db::list_apps_with_kinds(&state.db).await?))
}

pub async fn get_app(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<App>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let app = db::fetch_app_with_kinds(&state.db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(app))
}

pub async fn update_app_statuses(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateAppStatusesPayload>,
) -> Result<Json<Vec<AppStatus>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM apps WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    replace_app_statuses(&mut tx, id, &body.statuses).await?;
    tx.commit().await?;

    Ok(Json(db::list_statuses_for_app(&state.db, id, true).await?))
}

pub async fn create_app(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateAppPayload>,
) -> Result<(StatusCode, Json<App>), AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let name = trim_cap(&body.name, 64);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }

    let local_kinds = clean_local_kinds(&body.local_kinds)?;
    let local_statuses = clean_local_statuses(&body.local_statuses)?;

    let mut tx = state.db.begin().await?;
    let global_ids = db::validate_global_kind_ids(&mut *tx, &body.global_kind_ids).await?;

    if global_ids.is_empty() && local_kinds.is_empty() {
        return Err(AppError::bad_request(
            "select at least 1 global kind or add an app-specific kind",
        ));
    }

    let mut status_inputs = match body.statuses {
        Some(list) => list,
        None if local_statuses.is_empty() => default_initial_statuses(&mut tx).await?,
        None => Vec::new(),
    };

    let id = sqlx::query("INSERT INTO apps (name) VALUES (?)")
        .bind(&name)
        .execute(&mut *tx)
        .await?
        .last_insert_rowid();

    for kind_id in &global_ids {
        sqlx::query("INSERT INTO app_global_kinds (app_id, kind_id) VALUES (?, ?)")
            .bind(id)
            .bind(*kind_id)
            .execute(&mut *tx)
            .await?;
    }

    for (kind_name, kind_key) in &local_kinds {
        sqlx::query("INSERT INTO kinds (app_id, name, key) VALUES (?, ?, ?)")
            .bind(id)
            .bind(kind_name)
            .bind(kind_key)
            .execute(&mut *tx)
            .await?;
    }
    db::check_no_kind_collision(&mut *tx, id, &global_ids).await?;

    for (s_name, s_key, s_weight) in &local_statuses {
        let status_id = sqlx::query(
            "INSERT INTO statuses (app_id, name, key, default_weight) VALUES (?, ?, ?, ?)",
        )
        .bind(id)
        .bind(s_name)
        .bind(s_key)
        .bind(*s_weight)
        .execute(&mut *tx)
        .await?
        .last_insert_rowid();
        status_inputs.push(AppStatusInput {
            status_id,
            weight: *s_weight,
        });
    }

    let validated_statuses = db::validate_app_statuses(&mut *tx, Some(id), &status_inputs).await?;
    for s in &validated_statuses {
        sqlx::query("INSERT INTO app_statuses (app_id, status_id, weight) VALUES (?, ?, ?)")
            .bind(id)
            .bind(s.status_id)
            .bind(s.weight)
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;

    let app = db::fetch_app_with_kinds(&state.db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok((StatusCode::CREATED, Json(app)))
}

pub async fn update_app(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateAppPayload>,
) -> Result<Json<App>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let name = body.name.map(|s| trim_cap(&s, 64));
    if name.as_deref() == Some("") {
        return Err(AppError::bad_request("name must not be empty"));
    }

    let mut tx = state.db.begin().await?;

    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM apps WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    if let Some(new_name) = &name {
        sqlx::query("UPDATE apps SET name = ? WHERE id = ?")
            .bind(new_name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }

    if let Some(raw_global_ids) = &body.global_kind_ids {
        let global_ids = db::validate_global_kind_ids(&mut *tx, raw_global_ids).await?;
        let (local_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM kinds WHERE app_id = ?")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;

        if global_ids.is_empty() && local_count == 0 {
            return Err(AppError::bad_request("app must have at least 1 kind"));
        }

        db::check_no_kind_collision(&mut *tx, id, &global_ids).await?;

        let in_use: Option<(i64,)> = if global_ids.is_empty() {
            sqlx::query_as(
                "SELECT t.kind_id
                 FROM tickets t
                 JOIN kinds k ON k.id = t.kind_id
                 WHERE t.app_id = ? AND k.app_id IS NULL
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
                 WHERE t.app_id = ",
            );
            qb.push_bind(id);
            qb.push(" AND k.app_id IS NULL AND t.kind_id NOT IN (");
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

        sqlx::query("DELETE FROM app_global_kinds WHERE app_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        for kind_id in &global_ids {
            sqlx::query("INSERT INTO app_global_kinds (app_id, kind_id) VALUES (?, ?)")
                .bind(id)
                .bind(*kind_id)
                .execute(&mut *tx)
                .await?;
        }
    }

    if let Some(status_inputs) = &body.statuses {
        replace_app_statuses(&mut tx, id, status_inputs).await?;
    }

    tx.commit().await?;

    let app = db::fetch_app_with_kinds(&state.db, id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(app))
}

pub async fn delete_app(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM apps WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let has_ticket: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE app_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if has_ticket.is_some() {
        return Err(AppError::conflict("cannot delete app while tickets exist"));
    }

    sqlx::query("DELETE FROM apps WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
