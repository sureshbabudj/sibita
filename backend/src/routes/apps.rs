use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{trim_cap, App, CreateAppPayload, UpdateAppPayload},
    AppState,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use std::{collections::HashSet, sync::Arc};

fn clean_local_kinds(raw: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let name = trim_cap(item, 32);
        if !name.is_empty() && seen.insert(name.to_lowercase()) {
            out.push(name);
        }
    }
    out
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

pub async fn create_app(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateAppPayload>,
) -> Result<(StatusCode, Json<App>), AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let name = trim_cap(&body.name, 64);
    if name.is_empty() {
        return Err(AppError::BadRequest("name must not be empty"));
    }

    let local_kinds = clean_local_kinds(&body.local_kinds);
    let mut tx = state.db.begin().await?;
    let global_ids = db::validate_global_kind_ids(&mut *tx, &body.global_kind_ids).await?;

    if global_ids.is_empty() && local_kinds.is_empty() {
        return Err(AppError::BadRequest(
            "select at least 1 global kind or add an app-specific kind",
        ));
    }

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

    for kind_name in &local_kinds {
        sqlx::query("INSERT INTO kinds (app_id, name) VALUES (?, ?)")
            .bind(id)
            .bind(kind_name)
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
        return Err(AppError::BadRequest("name must not be empty"));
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
            return Err(AppError::BadRequest("app must have at least 1 kind"));
        }

        // Prevent detaching a global kind that is still assigned to tickets on this app.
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
            return Err(AppError::Conflict(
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
        return Err(AppError::Conflict("cannot delete app while tickets exist"));
    }

    sqlx::query("DELETE FROM apps WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    let has_ticket: Option<(i64,)> = sqlx::query_as("SELECT id FROM tickets WHERE app_id = ? LIMIT 1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if has_ticket.is_some() {
        return Err(AppError::Conflict("cannot delete app while tickets exist"));
    }

    sqlx::query("DELETE FROM apps WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
