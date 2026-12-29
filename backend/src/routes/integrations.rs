use crate::{
    auth::{check_origin, require_auth, require_project_role, require_superadmin, Role},
    error::AppError,
    models::{IntegrationConfigView, IntegrationUpdatePayload},
    notifier::{
        merge_email_inherit, pick_email_project_fields, test_integration_delivery,
        NotificationEvent, TicketNotification,
    },
    AppState,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde_json::{json, Value};
use std::sync::Arc;

fn sanitize_config(provider: &str, mut config: Value) -> Value {
    if provider == "email" {
        if let Some(object) = config.as_object_mut() {
            if object
                .get("smtp_password")
                .and_then(|value| value.as_str())
                .is_some()
            {
                object.insert("smtp_password".to_string(), json!(""));
            }
        }
    }
    config
}

async fn merge_project_config(
    pool: &sqlx::SqlitePool,
    project_id: i64,
    provider: &str,
    mut config: Value,
) -> Result<Value, AppError> {
    if provider == "email"
        && config
            .get("smtp_password")
            .and_then(|value| value.as_str())
            .is_some_and(|value| value.is_empty())
    {
        if let Some((existing,)) = sqlx::query_as::<_, (String,)>(
            "SELECT config_json FROM project_integrations
                 WHERE project_id = ? AND provider = ?",
        )
        .bind(project_id)
        .bind(provider)
        .fetch_optional(pool)
        .await?
        {
            if let Ok(mut existing_json) = serde_json::from_str::<Value>(&existing) {
                if let (Some(next), Some(old)) =
                    (config.as_object_mut(), existing_json.as_object_mut())
                {
                    if let Some(password) = old.get("smtp_password") {
                        next.insert("smtp_password".to_string(), password.clone());
                    }
                }
            }
        }
    }
    Ok(config)
}

pub async fn list_global_integrations(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<IntegrationConfigView>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    let providers = ["discord", "slack", "webhook", "email"];
    let mut result = Vec::new();
    for provider in providers {
        let row = sqlx::query_as::<_, (i64, String)>(
            "SELECT enabled, config_json FROM global_integrations WHERE provider = ?",
        )
        .bind(provider)
        .fetch_optional(&state.read_db)
        .await?;
        let (enabled, config) = match row {
            Some((enabled, config_json)) => (
                enabled != 0,
                serde_json::from_str(&config_json).unwrap_or_else(|_| json!({})),
            ),
            None => (false, json!({})),
        };
        result.push(IntegrationConfigView {
            provider: provider.to_string(),
            enabled,
            mode: "global".to_string(),
            inherited: false,
            config: sanitize_config(provider, config),
        });
    }
    Ok(Json(result))
}

pub async fn update_global_integration(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(provider): Path<String>,
    Json(body): Json<IntegrationUpdatePayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_superadmin(&user)?;
    if !matches!(provider.as_str(), "discord" | "slack" | "webhook" | "email") {
        return Err(AppError::bad_request("unknown integration provider"));
    }
    let mut config = body.config;
    if provider == "email"
        && config
            .get("smtp_password")
            .and_then(|value| value.as_str())
            .is_some_and(|value| value.is_empty())
    {
        if let Some((existing,)) = sqlx::query_as::<_, (String,)>(
            "SELECT config_json FROM global_integrations WHERE provider = ?",
        )
        .bind(&provider)
        .fetch_optional(&state.read_db)
        .await?
        {
            if let Ok(mut existing_json) = serde_json::from_str::<Value>(&existing) {
                if let (Some(next), Some(old)) =
                    (config.as_object_mut(), existing_json.as_object_mut())
                {
                    if let Some(password) = old.get("smtp_password") {
                        next.insert("smtp_password".to_string(), password.clone());
                    }
                }
            }
        }
    }

    sqlx::query(
        "INSERT INTO global_integrations (provider, enabled, config_json, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(provider) DO UPDATE SET
           enabled = excluded.enabled,
           config_json = excluded.config_json,
           updated_at = datetime('now')",
    )
    .bind(&provider)
    .bind(body.enabled)
    .bind(config.to_string())
    .execute(&state.write_db)
    .await?;
    state.notifier.refresh_active(&state.read_db).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_project_integrations(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(project_id): Path<i64>,
) -> Result<Json<Vec<IntegrationConfigView>>, AppError> {
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    let mut result = Vec::new();
    for provider in ["discord", "slack", "webhook", "email"] {
        let project_row = sqlx::query_as::<_, (String, i64, String)>(
            "SELECT mode, enabled, config_json
             FROM project_integrations
             WHERE project_id = ? AND provider = ?",
        )
        .bind(project_id)
        .bind(provider)
        .fetch_optional(&state.read_db)
        .await?;

        let global_row = sqlx::query_as::<_, (i64, String)>(
            "SELECT enabled, config_json FROM global_integrations WHERE provider = ?",
        )
        .bind(provider)
        .fetch_optional(&state.read_db)
        .await?;

        let (mode, enabled, config, inherited) = match project_row {
            Some((mode, enabled, config_json)) => {
                let config = serde_json::from_str(&config_json).unwrap_or_else(|_| json!({}));
                let inherited = mode == "inherit";
                let effective_enabled = if inherited {
                    global_row.as_ref().is_some_and(|row| row.0 != 0)
                } else {
                    enabled != 0
                };
                let effective_config = if inherited {
                    let global_cfg = global_row
                        .as_ref()
                        .and_then(|row| serde_json::from_str(&row.1).ok())
                        .unwrap_or_else(|| json!({}));
                    if provider == "email" {
                        merge_email_inherit(&global_cfg, &config)
                    } else {
                        global_cfg
                    }
                } else {
                    config
                };
                (mode, effective_enabled, effective_config, inherited)
            }
            None => {
                let enabled = global_row.as_ref().is_some_and(|row| row.0 != 0);
                let config = global_row
                    .as_ref()
                    .and_then(|row| serde_json::from_str(&row.1).ok())
                    .unwrap_or_else(|| json!({}));
                ("inherit".to_string(), enabled, config, true)
            }
        };
        result.push(IntegrationConfigView {
            provider: provider.to_string(),
            enabled,
            mode,
            inherited,
            config: sanitize_config(provider, config),
        });
    }
    Ok(Json(result))
}

pub async fn update_project_integration(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, provider)): Path<(i64, String)>,
    Json(body): Json<IntegrationUpdatePayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    if !matches!(provider.as_str(), "discord" | "slack" | "webhook" | "email") {
        return Err(AppError::bad_request("unknown integration provider"));
    }
    if !matches!(body.mode.as_str(), "inherit" | "override" | "disabled") {
        return Err(AppError::bad_request(
            "mode must be inherit, override, or disabled",
        ));
    }

    let config = if body.mode == "inherit" {
        if provider == "email" {
            pick_email_project_fields(&body.config)
        } else if let Some((config_json,)) = sqlx::query_as::<_, (String,)>(
            "SELECT config_json FROM global_integrations WHERE provider = ?",
        )
        .bind(&provider)
        .fetch_optional(&state.read_db)
        .await?
        {
            serde_json::from_str(&config_json).unwrap_or_else(|_| json!({}))
        } else {
            json!({})
        }
    } else {
        merge_project_config(&state.read_db, project_id, &provider, body.config).await?
    };
    sqlx::query(
        "INSERT INTO project_integrations
           (project_id, provider, mode, enabled, config_json, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(project_id, provider) DO UPDATE SET
           mode = excluded.mode,
           enabled = excluded.enabled,
           config_json = excluded.config_json,
           updated_at = datetime('now')",
    )
    .bind(project_id)
    .bind(&provider)
    .bind(&body.mode)
    .bind(body.enabled)
    .bind(config.to_string())
    .execute(&state.write_db)
    .await?;
    state.notifier.refresh_active(&state.read_db).await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn test_project_integration(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path((project_id, provider)): Path<(i64, String)>,
    Json(body): Json<IntegrationUpdatePayload>,
) -> Result<StatusCode, AppError> {
    check_origin(&headers, &state.allowed_origins)?;
    let user = require_auth(&state.read_db, &headers).await?;
    require_project_role(&state.read_db, &user, project_id, Role::Owner).await?;
    if !matches!(provider.as_str(), "discord" | "slack" | "webhook" | "email") {
        return Err(AppError::bad_request("unknown integration provider"));
    }
    if body.mode == "disabled" {
        return Err(AppError::bad_request(
            "enable inherit or override before sending a test",
        ));
    }
    let config = if body.mode == "inherit" {
        let global_cfg = if let Some((config_json,)) = sqlx::query_as::<_, (String,)>(
            "SELECT config_json FROM global_integrations WHERE provider = ?",
        )
        .bind(&provider)
        .fetch_optional(&state.read_db)
        .await?
        {
            serde_json::from_str(&config_json).unwrap_or_else(|_| json!({}))
        } else {
            json!({})
        };
        if provider == "email" {
            merge_email_inherit(&global_cfg, &body.config)
        } else {
            global_cfg
        }
    } else {
        merge_project_config(&state.read_db, project_id, &provider, body.config).await?
    };
    let project_name: (String,) = sqlx::query_as("SELECT name FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(&state.read_db)
        .await?
        .ok_or(AppError::NotFound)?;
    let item = TicketNotification {
        event: NotificationEvent::Test,
        project_id,
        project: project_name.0,
        kind: "test".to_string(),
        status: "New".to_string(),
        status_key: "new".to_string(),
        old_status: None,
        priority: crate::models::TicketPriority::Normal,
        name: "Sibita".to_string(),
        email: String::new(),
        title: "Integration test".to_string(),
        description: "This is a test notification from Sibita.".to_string(),
        assignee_id: None,
        assignee_username: None,
        actor_user_id: Some(user.id),
        comment_author: None,
    };
    let timeout_secs = state.settings.snapshot().webhook_timeout_secs;
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .build()
        .map_err(|error| AppError::bad_request(error.to_string()))?;
    test_integration_delivery(&state.read_db, &http, &provider, &config, &item)
        .await
        .map_err(AppError::bad_request)?;
    Ok(StatusCode::NO_CONTENT)
}
