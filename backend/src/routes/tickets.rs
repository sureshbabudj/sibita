use crate::{
    auth::check_secret,
    db,
    error::AppError,
    models::{trim_cap, ListParams, Ticket, TicketPriority, TicketStatus, UpdatePayload},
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
        "SELECT t.id, t.app_id, a.name AS app_name, t.kind_id, k.name AS kind_name,
                t.name, t.email, t.message, t.status, t.priority, t.created_at
         FROM tickets t
         JOIN apps a ON a.id = t.app_id
         JOIN kinds k ON k.id = t.kind_id
         WHERE 1=1",
    );
    if let Some(app_id) = params.app_id {
        qb.push(" AND t.app_id = ").push_bind(app_id);
    }
    if let Some(kind_id) = params.kind_id {
        qb.push(" AND t.kind_id = ").push_bind(kind_id);
    }
    if let Some(status) = params.status {
        qb.push(" AND t.status = ").push_bind(status);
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

    if body.app_id.is_some() || body.kind_id.is_some() {
        let (cur_app_id, cur_kind_id): (i64, i64) =
            sqlx::query_as("SELECT app_id, kind_id FROM tickets WHERE id = ?")
                .bind(id)
                .fetch_optional(&state.db)
                .await?
                .ok_or(AppError::NotFound)?;

        let next_app_id = body.app_id.unwrap_or(cur_app_id);
        let next_kind_id = body.kind_id.unwrap_or(cur_kind_id);
        db::resolve_app_and_kind(&state.db, next_app_id, next_kind_id).await?;
    }

    let res = sqlx::query(
        "UPDATE tickets SET
            app_id = COALESCE(?, app_id),
            kind_id = COALESCE(?, kind_id),
            name = COALESCE(?, name),
            email = COALESCE(?, email),
            message = COALESCE(?, message),
            status = COALESCE(?, status),
            priority = COALESCE(?, priority),
            priority_rank = COALESCE(?, priority_rank)
         WHERE id = ?",
    )
    .bind(body.app_id)
    .bind(body.kind_id)
    .bind(body.name.map(|s| trim_cap(&s, 100)))
    .bind(body.email.map(|s| trim_cap(&s, 150)))
    .bind(body.message.map(|s| trim_cap(&s, 1500)))
    .bind(body.status)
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
    let row: Option<(TicketStatus,)> = sqlx::query_as("SELECT status FROM tickets WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    let Some((status,)) = row else {
        return Err(AppError::NotFound);
    };

    if status != TicketStatus::Done {
        return Err(AppError::Conflict(
            "cannot delete ticket unless its status is done",
        ));
    }

    sqlx::query("DELETE FROM tickets WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
