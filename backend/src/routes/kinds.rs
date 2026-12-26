use crate::{
    auth::{check_origin, require_auth, require_project_role, require_superadmin, Role},
    db,
    error::AppError,
    models::{
        clean_key, trim_cap, CreateKindPayload, EffectiveParams, Kind, KindRow, UpdateKindPayload,
    },
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use std::sync::Arc;

fn clean_kind_name(raw: &str) -> Result<String, AppError> {
    let name = trim_cap(raw, 40);
    if name.is_empty() {
        return Err(AppError::bad_request("name must not be empty"));
    }
    Ok(name)
}

async fn insert_kind(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    project_id: Option<i64>,
    name: &str,
    key: &str,
) -> Result<Kind, AppError> {
    let id = sqlx::query("INSERT INTO kinds (project_id, name, key) VALUES (?, ?, ?)")
        .bind(project_id)
        .bind(name)
        .bind(key)
        .execute(&mut **tx)
        .await?
        .last_insert_rowid();

    let row = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&mut **tx)
    .await?;

    Ok(Kind::from(row))
}

pub async fn list_global_kinds(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<Kind>>, AppError> {
    let _user = require_auth(&state.read_db, &headers).await?;
    let rows = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds WHERE project_id IS NULL ORDER BY id ASC",
    )
    .fetch_all(&state.read_db)
    .await?;
    Ok(Json(rows.into_iter().map(Kind::from).collect()))
}

pub async fn create_global_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateKindPayload>,
) -> Result<(StatusCode, Json<Kind>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    let name = clean_kind_name(&body.name)?;
    let key = clean_key(&body.key, 32)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let kind = insert_kind(&mut tx, None, &name, &key).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(kind)))
}

pub async fn update_global_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdateKindPayload>,
) -> Result<Json<Kind>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    let name = match body.name {
        Some(raw) => Some(clean_kind_name(&raw)?),
        None => None,
    };
    let key = match body.key {
        Some(raw) => Some(clean_key(&raw, 32)?),
        None => None,
    };

    let res = sqlx::query(
        "UPDATE kinds SET
            name = COALESCE(?, name),
            key = COALESCE(?, key)
         WHERE id = ? AND project_id IS NULL",
    )
    .bind(name)
    .bind(key)
    .bind(id)
    .execute(&state.write_db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let row = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.read_db)
    .await?;
    Ok(Json(Kind::from(row)))
}

pub async fn delete_global_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM kinds WHERE id = ? AND project_id IS NULL")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let in_use: Option<(i64,)> = sqlx::query_as("SELECT id FROM tickets WHERE kind_id = ? LIMIT 1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    if in_use.is_some() {
        return Err(AppError::conflict(
            "cannot remove kind that is assigned to existing tickets",
        ));
    }

    let stranded_project: Option<(i64,)> = sqlx::query_as(
        "SELECT pgk.project_id
         FROM project_global_kinds pgk
         WHERE pgk.kind_id = ?
           AND (
             (SELECT COUNT(*) FROM project_global_kinds WHERE project_id = pgk.project_id)
             + (SELECT COUNT(*) FROM kinds WHERE project_id = pgk.project_id)
           ) <= 1
         LIMIT 1",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    if stranded_project.is_some() {
        return Err(AppError::conflict(
            "cannot delete the only kind on a project",
        ));
    }

    sqlx::query("DELETE FROM kinds WHERE id = ? AND project_id IS NULL")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_project_kinds(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Query(params): Query<EffectiveParams>,
) -> Result<Json<Vec<Kind>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Viewer).await?;
    db::fetch_project_row(&state.read_db, project_id)
        .await?
        .ok_or(AppError::NotFound)?;
    let kinds = db::list_kinds_for_project(&state.read_db, project_id, params.effective).await?;
    Ok(Json(kinds))
}

pub async fn create_project_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
    Json(body): Json<CreateKindPayload>,
) -> Result<(StatusCode, Json<Kind>), AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let name = clean_kind_name(&body.name)?;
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
        "SELECT k.name
         FROM project_global_kinds pgk
         JOIN kinds k ON k.id = pgk.kind_id
         WHERE pgk.project_id = ? AND (k.name = ? OR k.key = ?)
         LIMIT 1",
    )
    .bind(project_id)
    .bind(&name)
    .bind(&key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((conflict_name,)) = global_collision {
        return Err(AppError::conflict(format!(
            "kind '{conflict_name}' is already enabled on this project"
        )));
    }

    let kind = insert_kind(&mut tx, Some(project_id), &name, &key).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(kind)))
}

pub async fn update_project_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, kind_id)): Path<(i64, i64)>,
    Json(body): Json<UpdateKindPayload>,
) -> Result<Json<Kind>, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let name = match body.name {
        Some(raw) => Some(clean_kind_name(&raw)?),
        None => None,
    };
    let key = match body.key {
        Some(raw) => Some(clean_key(&raw, 32)?),
        None => None,
    };

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let current: Option<(String, String)> =
        sqlx::query_as("SELECT name, key FROM kinds WHERE id = ? AND project_id = ?")
            .bind(kind_id)
            .bind(project_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((cur_name, cur_key)) = current else {
        return Err(AppError::NotFound);
    };
    let next_name = name.clone().unwrap_or(cur_name);
    let next_key = key.clone().unwrap_or(cur_key);

    let global_collision: Option<(String,)> = sqlx::query_as(
        "SELECT k.name
         FROM project_global_kinds pgk
         JOIN kinds k ON k.id = pgk.kind_id
         WHERE pgk.project_id = ? AND (k.name = ? OR k.key = ?)
         LIMIT 1",
    )
    .bind(project_id)
    .bind(&next_name)
    .bind(&next_key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((conflict_name,)) = global_collision {
        return Err(AppError::conflict(format!(
            "kind '{conflict_name}' is already enabled on this project"
        )));
    }

    sqlx::query(
        "UPDATE kinds SET
            name = COALESCE(?, name),
            key = COALESCE(?, key)
         WHERE id = ? AND project_id = ?",
    )
    .bind(name)
    .bind(key)
    .bind(kind_id)
    .bind(project_id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let row = sqlx::query_as::<_, KindRow>(
        "SELECT id, project_id, name, key, created_at FROM kinds WHERE id = ?",
    )
    .bind(kind_id)
    .fetch_one(&state.read_db)
    .await?;
    Ok(Json(Kind::from(row)))
}

pub async fn delete_project_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, kind_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;

    let mut tx = db::begin_immediate(&state.write_db).await?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM kinds WHERE id = ? AND project_id = ?")
            .bind(kind_id)
            .bind(project_id)
            .fetch_optional(&mut *tx)
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let in_use: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE project_id = ? AND kind_id = ? LIMIT 1")
            .bind(project_id)
            .bind(kind_id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_use.is_some() {
        return Err(AppError::conflict(
            "cannot remove kind that is assigned to existing tickets",
        ));
    }

    if db::count_project_kinds(&mut *tx, project_id).await? <= 1 {
        return Err(AppError::bad_request("project must have at least 1 kind"));
    }

    sqlx::query("DELETE FROM kinds WHERE id = ? AND project_id = ?")
        .bind(kind_id)
        .bind(project_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
