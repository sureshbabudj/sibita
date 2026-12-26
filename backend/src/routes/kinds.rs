use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{trim_cap, Kind, KindListParams, KindPayload, KindRow},
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use std::sync::Arc;

fn clean_kind_name(raw: &str) -> Result<String, AppError> {
    let name = trim_cap(raw, 32);
    if name.is_empty() {
        return Err(AppError::BadRequest("name must not be empty"));
    }
    Ok(name)
}

async fn insert_kind(
    pool: &sqlx::SqlitePool,
    app_id: Option<i64>,
    name: &str,
) -> Result<Kind, AppError> {
    let id = sqlx::query("INSERT INTO kinds (app_id, name) VALUES (?, ?)")
        .bind(app_id)
        .bind(name)
        .execute(pool)
        .await?
        .last_insert_rowid();

    let row =
        sqlx::query_as::<_, KindRow>("SELECT id, app_id, name, created_at FROM kinds WHERE id = ?")
            .bind(id)
            .fetch_one(pool)
            .await?;

    Ok(Kind::from(row))
}

pub async fn list_global_kinds(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<Kind>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let rows = sqlx::query_as::<_, KindRow>(
        "SELECT id, app_id, name, created_at FROM kinds WHERE app_id IS NULL ORDER BY id ASC",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows.into_iter().map(Kind::from).collect()))
}

pub async fn create_global_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<KindPayload>,
) -> Result<(StatusCode, Json<Kind>), AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = clean_kind_name(&body.name)?;
    Ok((
        StatusCode::CREATED,
        Json(insert_kind(&state.db, None, &name).await?),
    ))
}

pub async fn update_global_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<KindPayload>,
) -> Result<Json<Kind>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = clean_kind_name(&body.name)?;

    let res = sqlx::query("UPDATE kinds SET name = ? WHERE id = ? AND app_id IS NULL")
        .bind(&name)
        .bind(id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let row =
        sqlx::query_as::<_, KindRow>("SELECT id, app_id, name, created_at FROM kinds WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    Ok(Json(Kind::from(row)))
}

pub async fn delete_global_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;

    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM kinds WHERE id = ? AND app_id IS NULL")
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
        return Err(AppError::Conflict(
            "cannot remove kind that is assigned to existing tickets",
        ));
    }

    // Refuse deletion if any app would be left with zero kinds.
    let stranded_app: Option<(i64,)> = sqlx::query_as(
        "SELECT agk.app_id
         FROM app_global_kinds agk
         WHERE agk.kind_id = ?
           AND (
             (SELECT COUNT(*) FROM app_global_kinds WHERE app_id = agk.app_id)
             + (SELECT COUNT(*) FROM kinds WHERE app_id = agk.app_id)
           ) <= 1
         LIMIT 1",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    if stranded_app.is_some() {
        return Err(AppError::Conflict("cannot delete the only kind on an app"));
    }

    sqlx::query("DELETE FROM kinds WHERE id = ? AND app_id IS NULL")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_app_kinds(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(app_id): Path<i64>,
    Query(params): Query<KindListParams>,
) -> Result<Json<Vec<Kind>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    db::fetch_app_row(&state.db, app_id)
        .await?
        .ok_or(AppError::NotFound)?;
    let kinds = db::list_kinds_for_app(&state.db, app_id, params.effective).await?;
    Ok(Json(kinds))
}

pub async fn create_app_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(app_id): Path<i64>,
    Json(body): Json<KindPayload>,
) -> Result<(StatusCode, Json<Kind>), AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    db::fetch_app_row(&state.db, app_id)
        .await?
        .ok_or(AppError::NotFound)?;
    let name = clean_kind_name(&body.name)?;
    Ok((
        StatusCode::CREATED,
        Json(insert_kind(&state.db, Some(app_id), &name).await?),
    ))
}

pub async fn update_app_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((app_id, kind_id)): Path<(i64, i64)>,
    Json(body): Json<KindPayload>,
) -> Result<Json<Kind>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;
    let name = clean_kind_name(&body.name)?;

    let res = sqlx::query("UPDATE kinds SET name = ? WHERE id = ? AND app_id = ?")
        .bind(&name)
        .bind(kind_id)
        .bind(app_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let row =
        sqlx::query_as::<_, KindRow>("SELECT id, app_id, name, created_at FROM kinds WHERE id = ?")
            .bind(kind_id)
            .fetch_one(&state.db)
            .await?;
    Ok(Json(Kind::from(row)))
}

pub async fn delete_app_kind(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((app_id, kind_id)): Path<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM kinds WHERE id = ? AND app_id = ?")
        .bind(kind_id)
        .bind(app_id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let in_use: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM tickets WHERE app_id = ? AND kind_id = ? LIMIT 1")
            .bind(app_id)
            .bind(kind_id)
            .fetch_optional(&mut *tx)
            .await?;
    if in_use.is_some() {
        return Err(AppError::Conflict(
            "cannot remove kind that is assigned to existing tickets",
        ));
    }

    if db::count_app_kinds(&mut *tx, app_id).await? <= 1 {
        return Err(AppError::BadRequest("app must have at least 1 kind"));
    }

    sqlx::query("DELETE FROM kinds WHERE id = ? AND app_id = ?")
        .bind(kind_id)
        .bind(app_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
