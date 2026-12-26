use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{trim_cap, ListParams, Ticket, TicketPriority, UpdatePayload},
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use sqlx::QueryBuilder;
use std::sync::Arc;

const DEFAULT_LIST_LIMIT: u32 = 500;
const MAX_LIST_LIMIT: u32 = 500;

pub async fn list_tickets(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<ListParams>,
) -> Result<Json<Vec<Ticket>>, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut qb = QueryBuilder::new(
        "SELECT t.id, t.project_id, p.name AS project_name,
                t.kind_id, k.name AS kind_name, k.key AS kind_key,
                t.status_id, s.name AS status_name, s.key AS status_key,
                t.name, t.email, t.message, t.priority, t.created_at
         FROM tickets t
         JOIN projects p ON p.id = t.project_id
         JOIN kinds k ON k.id = t.kind_id
         JOIN statuses s ON s.id = t.status_id
         WHERE 1=1",
    );
    if let Some(project_id) = params.project_id {
        qb.push(" AND t.project_id = ").push_bind(project_id);
    }
    if let Some(kind_id) = params.kind_id {
        qb.push(" AND t.kind_id = ").push_bind(kind_id);
    }
    if let Some(status_id) = params.status_id {
        qb.push(" AND t.status_id = ").push_bind(status_id);
    }
    if let Some(priority) = params.priority {
        qb.push(" AND t.priority = ").push_bind(priority);
    }
    if let Some(before_id) = params.before_id {
        qb.push(" AND t.id < ").push_bind(before_id);
    }

    let limit = i64::from(
        params
            .limit
            .unwrap_or(DEFAULT_LIST_LIMIT)
            .clamp(1, MAX_LIST_LIMIT),
    );
    qb.push(" ORDER BY t.priority_rank ASC, t.id DESC LIMIT ")
        .push_bind(limit);

    let rows = qb.build_query_as::<Ticket>().fetch_all(&state.db).await?;
    Ok(Json(rows))
}

pub async fn update_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<UpdatePayload>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    if body.project_id.is_some() || body.kind_id.is_some() || body.status_id.is_some() {
        let (cur_project_id, cur_kind_id, cur_status_id): (i64, i64, i64) =
            sqlx::query_as("SELECT project_id, kind_id, status_id FROM tickets WHERE id = ?")
                .bind(id)
                .fetch_optional(&state.db)
                .await?
                .ok_or(AppError::NotFound)?;

        let next_project_id = body.project_id.unwrap_or(cur_project_id);
        let next_kind_id = body.kind_id.unwrap_or(cur_kind_id);
        let next_status_id = body.status_id.unwrap_or(cur_status_id);

        if body.project_id.is_some() || body.kind_id.is_some() {
            db::resolve_project_and_kind(&state.db, next_project_id, next_kind_id).await?;
        }
        if body.project_id.is_some() || body.status_id.is_some() {
            db::resolve_project_status(&state.db, next_project_id, next_status_id).await?;
        }
    }

    let res = sqlx::query(
        "UPDATE tickets SET
            project_id = COALESCE(?, project_id),
            kind_id = COALESCE(?, kind_id),
            status_id = COALESCE(?, status_id),
            name = COALESCE(?, name),
            email = COALESCE(?, email),
            message = COALESCE(?, message),
            priority = COALESCE(?, priority),
            priority_rank = COALESCE(?, priority_rank)
         WHERE id = ?",
    )
    .bind(body.project_id)
    .bind(body.kind_id)
    .bind(body.status_id)
    .bind(body.name.map(|s| trim_cap(&s, 100)))
    .bind(body.email.map(|s| trim_cap(&s, 150)))
    .bind(body.message.map(|s| trim_cap(&s, 1500)))
    .bind(body.priority)
    .bind(body.priority.map(TicketPriority::rank))
    .bind(id)
    .execute(&state.db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::OK)
}

pub async fn delete_ticket(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<StatusCode, AppError> {
    check_secret(&headers, "x-admin-secret", &state.admin_secret)?;

    let mut tx = state.db.begin().await?;
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT s.key
         FROM tickets t
         JOIN statuses s ON s.id = t.status_id
         WHERE t.id = ?",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((status_key,)) = row else {
        return Err(AppError::NotFound);
    };

    if !status_key.eq_ignore_ascii_case("done") {
        return Err(AppError::conflict(
            "cannot delete ticket unless its status is Done",
        ));
    }

    sqlx::query("DELETE FROM tickets WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
