use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{
        clean_key, trim_cap, AppStatus, AppStatusRow, CreateStatusPayload, EffectiveParams, Status,
        StatusRow, UpdateAppStatusPayload, UpdateStatusPayload,
    },
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use std::sync::Arc;

pub async fn list_global_statuses(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<Status>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let rows = sqlx::query_as::<_, StatusRow>(
        "SELECT id, app_id, name, key, default_weight
         FROM statuses
         WHERE app_id IS NULL
         ORDER BY default_weight ASC, id ASC",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows.into_iter().map(Status::from).collect()))
}

pub async fn create_global_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateStatusPayload>,
) -> Result<(StatusCode, Json<Status>), AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = trim_cap(&body.name, 40);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = clean_key(&body.key, 32)?;

    let id = sqlx::query(
        "INSERT INTO statuses (app_id, name, key, default_weight) VALUES (NULL, ?, ?, ?)",
    )
    .bind(&name)
    .bind(&key)
    .bind(body.default_weight)
    .execute(&state.db)
    .await?
    .last_insert_rowid();

    let row = sqlx::query_as::<_, StatusRow>(
        "SELECT id, app_id, name, key, default_weight FROM statuses WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(Status::from(row))))
}

pub async fn update_global_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateStatusPayload>,
) -> Result<Json<Status>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = body.name.map(|s| trim_cap(&s, 40));
    if name.as_deref() == Some("") {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = match body.key {
        Some(raw) => Some(clean_key(&raw, 32)?),
        None => None,
    };

    let res = sqlx::query(
        "UPDATE statuses SET
            name = COALESCE(?, name),
            key = COALESCE(?, key),
            default_weight = COALESCE(?, default_weight)
         WHERE id = ? AND app_id IS NULL",
    )
    .bind(name)
    .bind(key)
    .bind(body.default_weight)
    .bind(id)
    .execute(&state.db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let row = sqlx::query_as::<_, StatusRow>(
        "SELECT id, app_id, name, key, default_weight FROM statuses WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(Status::from(row)))
}

pub async fn delete_global_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM statuses WHERE id = ? AND app_id IS NULL")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let in_tickets: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE status_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_tickets.is_some() {
        return Err(AppError::conflict(
            "cannot delete status that is assigned to existing tickets",
        ));
    }

    let in_apps: Option<(i64,)> =
        sqlx::query_as("SELECT app_id FROM app_statuses WHERE status_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_apps.is_some() {
        return Err(AppError::conflict(
            "cannot delete status that is enabled on one or more apps",
        ));
    }

    sqlx::query("DELETE FROM statuses WHERE id = ? AND app_id IS NULL")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_app_statuses(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(app_id): Path<i64>,
    Query(params): Query<EffectiveParams>,
) -> Result<Json<Vec<AppStatus>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    db::fetch_app_row(&state.db, app_id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(
        db::list_statuses_for_app(&state.db, app_id, params.effective).await?,
    ))
}

#[derive(serde::Deserialize)]
pub struct CreateAppStatusPayload {
    pub name: String,
    pub key: String,
    pub weight: i64,
}

pub async fn create_app_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(app_id): Path<i64>,
    Json(body): Json<CreateAppStatusPayload>,
) -> Result<(StatusCode, Json<AppStatus>), AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = trim_cap(&body.name, 40);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = clean_key(&body.key, 32)?;

    let mut tx = state.db.begin().await?;
    let app_exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM apps WHERE id = ?")
        .bind(app_id)
        .fetch_optional(&mut *tx)
        .await?;
    if app_exists.is_none() {
        return Err(AppError::NotFound);
    }

    // Prevent colliding with an already-enabled global status on this app.
    let global_collision: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM app_statuses a
         JOIN statuses s ON s.id = a.status_id
         WHERE a.app_id = ? AND s.app_id IS NULL AND (s.name = ? OR s.key = ?)
         LIMIT 1",
    )
    .bind(app_id)
    .bind(&name)
    .bind(&key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((conflict_name,)) = global_collision {
        return Err(AppError::conflict(format!(
            "status '{conflict_name}' is already enabled on this app"
        )));
    }

    // Check duplicate weight against currently enabled statuses for a clear error message.
    let weight_collision: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM app_statuses a
         JOIN statuses s ON s.id = a.status_id
         WHERE a.app_id = ? AND a.weight = ?
         LIMIT 1",
    )
    .bind(app_id)
    .bind(body.weight)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((other_name,)) = weight_collision {
        return Err(AppError::conflict(format!(
            "{other_name} and {name} have the same weight ({}). Assign different weights to control their order.",
            body.weight
        )));
    }

    let id =
        sqlx::query("INSERT INTO statuses (app_id, name, key, default_weight) VALUES (?, ?, ?, ?)")
            .bind(app_id)
            .bind(&name)
            .bind(&key)
            .bind(body.weight)
            .execute(&mut *tx)
            .await?
            .last_insert_rowid();

    sqlx::query("INSERT INTO app_statuses (app_id, status_id, weight) VALUES (?, ?, ?)")
        .bind(app_id)
        .bind(id)
        .bind(body.weight)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    let row = sqlx::query_as::<_, AppStatusRow>(
        "SELECT s.id, s.app_id, s.name, s.key, a.weight
         FROM app_statuses a
         JOIN statuses s ON s.id = a.status_id
         WHERE a.app_id = ? AND s.id = ?",
    )
    .bind(app_id)
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(AppStatus::from(row))))
}

pub async fn update_app_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((app_id, status_id)): Path<(i64, i64)>,
    Json(body): Json<UpdateAppStatusPayload>,
) -> Result<Json<AppStatus>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = body.name.map(|s| trim_cap(&s, 40));
    if name.as_deref() == Some("") {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = match body.key {
        Some(raw) => Some(clean_key(&raw, 32)?),
        None => None,
    };

    let mut tx = state.db.begin().await?;
    let current: Option<(String, String)> =
        sqlx::query_as("SELECT name, key FROM statuses WHERE id = ? AND app_id = ?")
            .bind(status_id)
            .bind(app_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((cur_name, cur_key)) = current else {
        return Err(AppError::NotFound);
    };
    let next_name = name.clone().unwrap_or(cur_name);
    let next_key = key.clone().unwrap_or(cur_key);

    let global_collision: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM app_statuses a
         JOIN statuses s ON s.id = a.status_id
         WHERE a.app_id = ? AND s.app_id IS NULL AND (s.name = ? OR s.key = ?)
         LIMIT 1",
    )
    .bind(app_id)
    .bind(&next_name)
    .bind(&next_key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((conflict_name,)) = global_collision {
        return Err(AppError::conflict(format!(
            "status '{conflict_name}' is already enabled on this app"
        )));
    }

    if let Some(weight) = body.weight {
        let weight_collision: Option<(String,)> = sqlx::query_as(
            "SELECT s.name
             FROM app_statuses a
             JOIN statuses s ON s.id = a.status_id
             WHERE a.app_id = ? AND a.weight = ? AND a.status_id <> ?
             LIMIT 1",
        )
        .bind(app_id)
        .bind(weight)
        .bind(status_id)
        .fetch_optional(&mut *tx)
        .await?;
        if let Some((other_name,)) = weight_collision {
            return Err(AppError::conflict(format!(
                "{other_name} and {next_name} have the same weight ({weight}). Assign different weights to control their order."
            )));
        }

        sqlx::query("UPDATE app_statuses SET weight = ? WHERE app_id = ? AND status_id = ?")
            .bind(weight)
            .bind(app_id)
            .bind(status_id)
            .execute(&mut *tx)
            .await?;
    }

    sqlx::query(
        "UPDATE statuses SET
            name = COALESCE(?, name),
            key = COALESCE(?, key),
            default_weight = COALESCE(?, default_weight)
         WHERE id = ? AND app_id = ?",
    )
    .bind(name)
    .bind(key)
    .bind(body.weight)
    .bind(status_id)
    .bind(app_id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let row = sqlx::query_as::<_, AppStatusRow>(
        "SELECT s.id, s.app_id, s.name, s.key, a.weight
         FROM app_statuses a
         JOIN statuses s ON s.id = a.status_id
         WHERE a.app_id = ? AND s.id = ?",
    )
    .bind(app_id)
    .bind(status_id)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(AppStatus::from(row)))
}

pub async fn delete_app_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((app_id, status_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM statuses WHERE id = ? AND app_id = ?")
            .bind(status_id)
            .bind(app_id)
            .fetch_optional(&mut *tx)
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let in_use: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE app_id = ? AND status_id = ? LIMIT 1")
            .bind(app_id)
            .bind(status_id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_use.is_some() {
        return Err(AppError::conflict(
            "cannot remove status that is assigned to existing tickets",
        ));
    }

    let (enabled_count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM app_statuses WHERE app_id = ?")
            .bind(app_id)
            .fetch_one(&mut *tx)
            .await?;
    if enabled_count <= 1 {
        return Err(AppError::bad_request("app must have at least 1 status"));
    }

    sqlx::query("DELETE FROM app_statuses WHERE app_id = ? AND status_id = ?")
        .bind(app_id)
        .bind(status_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM statuses WHERE id = ? AND app_id = ?")
        .bind(status_id)
        .bind(app_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
