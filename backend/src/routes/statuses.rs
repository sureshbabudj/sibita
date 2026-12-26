use crate::{
    auth::{check_origin, require_auth, require_project_role, require_superadmin, Role},
    db,
    error::AppError,
    models::{
        clean_key, trim_cap, CreateStatusPayload, EffectiveParams, ProjectStatus, ProjectStatusRow,
        Status, StatusRow, UpdateProjectStatusPayload, UpdateStatusPayload,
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
    let _user = require_auth(&state.read_db, &headers).await?;
    let rows = sqlx::query_as::<_, StatusRow>(
        "SELECT id, project_id, name, key, default_weight
         FROM statuses
         WHERE project_id IS NULL
         ORDER BY default_weight ASC, id ASC",
    )
    .fetch_all(&state.read_db)
    .await?;
    Ok(Json(rows.into_iter().map(Status::from).collect()))
}

pub async fn create_global_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateStatusPayload>,
) -> Result<(StatusCode, Json<Status>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    let name = trim_cap(&body.name, 40);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = clean_key(&body.key, 32)?;

    let id = sqlx::query(
        "INSERT INTO statuses (project_id, name, key, default_weight) VALUES (NULL, ?, ?, ?)",
    )
    .bind(&name)
    .bind(&key)
    .bind(body.default_weight)
    .execute(&state.write_db)
    .await?
    .last_insert_rowid();

    let row = sqlx::query_as::<_, StatusRow>(
        "SELECT id, project_id, name, key, default_weight FROM statuses WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.read_db)
    .await?;
    Ok((StatusCode::CREATED, Json(Status::from(row))))
}

pub async fn update_global_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateStatusPayload>,
) -> Result<Json<Status>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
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
         WHERE id = ? AND project_id IS NULL",
    )
    .bind(name)
    .bind(key)
    .bind(body.default_weight)
    .bind(id)
    .execute(&state.write_db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let row = sqlx::query_as::<_, StatusRow>(
        "SELECT id, project_id, name, key, default_weight FROM statuses WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.read_db)
    .await?;
    Ok(Json(Status::from(row)))
}

pub async fn delete_global_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM statuses WHERE id = ? AND project_id IS NULL")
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

    let in_projects: Option<(i64,)> =
        sqlx::query_as("SELECT project_id FROM project_statuses WHERE status_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_projects.is_some() {
        return Err(AppError::conflict(
            "cannot delete status that is enabled on one or more projects",
        ));
    }

    sqlx::query("DELETE FROM statuses WHERE id = ? AND project_id IS NULL")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_project_statuses(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Query(params): Query<EffectiveParams>,
) -> Result<Json<Vec<ProjectStatus>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;
    db::fetch_project_row(&state.read_db, project_id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(
        db::list_statuses_for_project(&state.read_db, project_id, params.effective).await?,
    ))
}

#[derive(serde::Deserialize)]
pub struct CreateProjectStatusPayload {
    pub name: String,
    pub key: String,
    pub weight: i64,
}

pub async fn create_project_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Json(body): Json<CreateProjectStatusPayload>,
) -> Result<(StatusCode, Json<ProjectStatus>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let name = trim_cap(&body.name, 40);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = clean_key(&body.key, 32)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let project_exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(&mut *tx)
        .await?;
    if project_exists.is_none() {
        return Err(AppError::NotFound);
    }

    let global_collision: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ? AND s.project_id IS NULL AND (s.name = ? OR s.key = ?)
         LIMIT 1",
    )
    .bind(project_id)
    .bind(&name)
    .bind(&key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((conflict_name,)) = global_collision {
        return Err(AppError::conflict(format!(
            "status '{conflict_name}' is already enabled on this project"
        )));
    }

    let weight_collision: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ? AND p.weight = ?
         LIMIT 1",
    )
    .bind(project_id)
    .bind(body.weight)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((other_name,)) = weight_collision {
        return Err(AppError::conflict(format!(
            "{other_name} and {name} have the same weight ({}). Assign different weights to control their order.",
            body.weight
        )));
    }

    let id = sqlx::query(
        "INSERT INTO statuses (project_id, name, key, default_weight) VALUES (?, ?, ?, ?)",
    )
    .bind(project_id)
    .bind(&name)
    .bind(&key)
    .bind(body.weight)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();

    sqlx::query("INSERT INTO project_statuses (project_id, status_id, weight) VALUES (?, ?, ?)")
        .bind(project_id)
        .bind(id)
        .bind(body.weight)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    let row = sqlx::query_as::<_, ProjectStatusRow>(
        "SELECT s.id, s.project_id, s.name, s.key, p.weight
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ? AND s.id = ?",
    )
    .bind(project_id)
    .bind(id)
    .fetch_one(&state.read_db)
    .await?;
    Ok((StatusCode::CREATED, Json(ProjectStatus::from(row))))
}

pub async fn update_project_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, status_id)): Path<(i64, i64)>,
    Json(body): Json<UpdateProjectStatusPayload>,
) -> Result<Json<ProjectStatus>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let name = body.name.map(|s| trim_cap(&s, 40));
    if name.as_deref() == Some("") {
        return Err(AppError::bad_request("name must not be empty"));
    }
    let key = match body.key {
        Some(raw) => Some(clean_key(&raw, 32)?),
        None => None,
    };

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let current: Option<(String, String)> =
        sqlx::query_as("SELECT name, key FROM statuses WHERE id = ? AND project_id = ?")
            .bind(status_id)
            .bind(project_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((cur_name, cur_key)) = current else {
        return Err(AppError::NotFound);
    };
    let next_name = name.clone().unwrap_or(cur_name);
    let next_key = key.clone().unwrap_or(cur_key);

    let global_collision: Option<(String,)> = sqlx::query_as(
        "SELECT s.name
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ? AND s.project_id IS NULL AND (s.name = ? OR s.key = ?)
         LIMIT 1",
    )
    .bind(project_id)
    .bind(&next_name)
    .bind(&next_key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((conflict_name,)) = global_collision {
        return Err(AppError::conflict(format!(
            "status '{conflict_name}' is already enabled on this project"
        )));
    }

    if let Some(weight) = body.weight {
        let weight_collision: Option<(String,)> = sqlx::query_as(
            "SELECT s.name
             FROM project_statuses p
             JOIN statuses s ON s.id = p.status_id
             WHERE p.project_id = ? AND p.weight = ? AND p.status_id <> ?
             LIMIT 1",
        )
        .bind(project_id)
        .bind(weight)
        .bind(status_id)
        .fetch_optional(&mut *tx)
        .await?;
        if let Some((other_name,)) = weight_collision {
            return Err(AppError::conflict(format!(
                "{other_name} and {next_name} have the same weight ({weight}). Assign different weights to control their order."
            )));
        }

        sqlx::query(
            "UPDATE project_statuses SET weight = ? WHERE project_id = ? AND status_id = ?",
        )
        .bind(weight)
        .bind(project_id)
        .bind(status_id)
        .execute(&mut *tx)
        .await?;
    }

    sqlx::query(
        "UPDATE statuses SET
            name = COALESCE(?, name),
            key = COALESCE(?, key),
            default_weight = COALESCE(?, default_weight)
         WHERE id = ? AND project_id = ?",
    )
    .bind(name)
    .bind(key)
    .bind(body.weight)
    .bind(status_id)
    .bind(project_id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let row = sqlx::query_as::<_, ProjectStatusRow>(
        "SELECT s.id, s.project_id, s.name, s.key, p.weight
         FROM project_statuses p
         JOIN statuses s ON s.id = p.status_id
         WHERE p.project_id = ? AND s.id = ?",
    )
    .bind(project_id)
    .bind(status_id)
    .fetch_one(&state.read_db)
    .await?;
    Ok(Json(ProjectStatus::from(row)))
}

pub async fn delete_project_status(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, status_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM statuses WHERE id = ? AND project_id = ?")
            .bind(status_id)
            .bind(project_id)
            .fetch_optional(&mut *tx)
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let in_use: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE project_id = ? AND status_id = ? LIMIT 1")
            .bind(project_id)
            .bind(status_id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_use.is_some() {
        return Err(AppError::conflict(
            "cannot remove status that is assigned to existing tickets",
        ));
    }

    let (enabled_count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM project_statuses WHERE project_id = ?")
            .bind(project_id)
            .fetch_one(&mut *tx)
            .await?;
    if enabled_count <= 1 {
        return Err(AppError::bad_request("project must have at least 1 status"));
    }

    sqlx::query("DELETE FROM project_statuses WHERE project_id = ? AND status_id = ?")
        .bind(project_id)
        .bind(status_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM statuses WHERE id = ? AND project_id = ?")
        .bind(status_id)
        .bind(project_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
