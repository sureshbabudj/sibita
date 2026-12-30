pub mod audit;
pub mod auth;
pub mod config;
pub mod db;
pub mod error;
pub mod models;
pub mod notifier;
pub mod routes;
pub mod settings;

use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderValue, Method},
    routing::{delete, get, patch, post},
    Router,
};
use axum_embed::{FallbackBehavior, ServeEmbed};
use notifier::Notifier;
use routes::{
    auth::{
        change_password, delete_me, forgot_password, login, logout, logout_all, me, reset_password,
        update_me,
    },
    health::health,
    ingest::ingest_ticket,
    ingest_keys::{create_ingest_key, list_ingest_keys, revoke_ingest_key},
    integrations::{
        list_global_integrations, list_project_integrations, test_project_integration,
        update_global_integration, update_project_integration,
    },
    invitations::{
        accept_invitation, create_invitation, list_project_invitations, preview_invitation,
        revoke_invitation,
    },
    kinds::{
        create_global_kind, create_project_kind, delete_global_kind, delete_project_kind,
        list_global_kinds, list_project_kinds, update_global_kind, update_project_kind,
    },
    projects::{
        add_project_member, create_project, delete_project, get_project, list_project_cards,
        list_project_members, list_projects, remove_project_member, search_project_members,
        update_project,
        update_project_member_role, update_project_statuses,
    },
    settings::{get_settings, update_settings},
    statuses::{
        create_global_status, create_project_status, delete_global_status, delete_project_status,
        list_global_statuses, list_project_statuses, update_global_status, update_project_status,
    },
    ticket_details::{
        create_attachment, create_comment, create_work_log, delete_attachment, delete_comment,
        delete_work_log, get_ticket_details, toggle_vote, toggle_watch, update_comment,
        update_work_log,
    },
    tickets::{
        create_ticket, delete_ticket, get_ticket, get_ticket_counts, list_assignees, list_tickets,
        update_ticket,
    },
    users::{
        delete_user, disable_user, enable_user, list_audit_events, list_users, set_superadmin,
        update_user,
    },
};
use rust_embed::RustEmbed;
use settings::RuntimeSettings;
use sqlx::SqlitePool;
use std::sync::Arc;
use tokio::sync::Semaphore;
use tower_http::{
    cors::{Any, CorsLayer},
    set_header::SetResponseHeaderLayer,
};

#[derive(Clone)]
pub struct AppState {
    pub write_db: SqlitePool,
    pub read_db: SqlitePool,
    pub notifier: Notifier,
    /// Optional instance-wide key accepted for every project.
    pub app_ingest_key: Option<String>,
    pub cookie_secure: bool,
    pub allowed_origins: Vec<String>,
    pub trust_proxy_headers: bool,
    pub password_hash_limit: Arc<Semaphore>,
    pub dummy_password_hash: String,
    pub settings: RuntimeSettings,
}

#[derive(RustEmbed, Clone)]
#[folder = "frontend_dist/"]
struct FrontendAssets;

pub fn build_app(state: Arc<AppState>) -> (Router, impl Fn() + Send + Sync + 'static) {
    // Only public /ingest accepts cross-origin requests from landing pages (no credentials).
    // All /api/* routes deny cross-origin access by default.
    let ingest_cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::POST, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::HeaderName::from_static("x-app-key"),
        ]);

    let ingest_route = Router::new()
        .route("/ingest", post(ingest_ticket))
        .layer(ingest_cors);

    let settings_for_prune = state.settings.clone();

    let app = Router::new()
        .route("/health", get(health))
        .merge(ingest_route)
        // Session & password routes
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/logout-all", post(logout_all))
        .route("/api/auth/me", get(me).patch(update_me).delete(delete_me))
        .route("/api/auth/password", post(change_password))
        .route("/api/auth/forgot-password", post(forgot_password))
        .route("/api/auth/reset-password", post(reset_password))
        // Public/authed invitation redemption (POST-only body tokens)
        .route("/api/invitations/preview", post(preview_invitation))
        .route("/api/invitations/accept", post(accept_invitation))
        // Superadmin user management & audit
        .route("/api/users", get(list_users))
        .route("/api/users/{id}", patch(update_user).delete(delete_user))
        .route("/api/users/{id}/disable", post(disable_user))
        .route("/api/users/{id}/enable", post(enable_user))
        .route("/api/users/{id}/superadmin", patch(set_superadmin))
        .route("/api/audit", get(list_audit_events))
        // Projects & memberships & invitations
        .route("/api/projects", get(list_projects).post(create_project))
        .route("/api/projects/cards", get(list_project_cards))
        .route(
            "/api/projects/{id}",
            get(get_project)
                .patch(update_project)
                .delete(delete_project),
        )
        .route(
            "/api/projects/{project_id}/ingest-keys",
            get(list_ingest_keys).post(create_ingest_key),
        )
        .route(
            "/api/projects/{project_id}/ingest-keys/{key_id}",
            delete(revoke_ingest_key),
        )
        .route(
            "/api/projects/{id}/members",
            get(list_project_members).post(add_project_member),
        )
        .route(
            "/api/projects/{id}/members/search",
            get(search_project_members),
        )
        .route(
            "/api/projects/{project_id}/members/{user_id}",
            patch(update_project_member_role).delete(remove_project_member),
        )
        .route(
            "/api/projects/{project_id}/invitations",
            get(list_project_invitations).post(create_invitation),
        )
        .route(
            "/api/projects/{project_id}/invitations/{invite_id}",
            delete(revoke_invitation),
        )
        .route(
            "/api/settings",
            get(get_settings).put(update_settings),
        )
        .route(
            "/api/integrations",
            get(list_global_integrations),
        )
        .route(
            "/api/integrations/{provider}",
            axum::routing::put(update_global_integration),
        )
        .route(
            "/api/projects/{project_id}/integrations",
            get(list_project_integrations),
        )
        .route(
            "/api/projects/{project_id}/integrations/{provider}",
            axum::routing::put(update_project_integration),
        )
        .route(
            "/api/projects/{project_id}/integrations/{provider}/test",
            post(test_project_integration),
        )
        .route(
            "/api/projects/{id}/statuses",
            get(list_project_statuses)
                .post(create_project_status)
                .put(update_project_statuses),
        )
        .route(
            "/api/projects/{project_id}/statuses/{status_id}",
            patch(update_project_status).delete(delete_project_status),
        )
        .route(
            "/api/projects/{project_id}/kinds",
            get(list_project_kinds).post(create_project_kind),
        )
        .route(
            "/api/projects/{project_id}/kinds/{kind_id}",
            patch(update_project_kind).delete(delete_project_kind),
        )
        .route(
            "/api/kinds",
            get(list_global_kinds).post(create_global_kind),
        )
        .route(
            "/api/kinds/{id}",
            patch(update_global_kind).delete(delete_global_kind),
        )
        .route(
            "/api/statuses",
            get(list_global_statuses).post(create_global_status),
        )
        .route(
            "/api/statuses/{id}",
            patch(update_global_status).delete(delete_global_status),
        )
        .route("/api/tickets", get(list_tickets).post(create_ticket))
        .route("/api/tickets/counts", get(get_ticket_counts))
        .route("/api/tickets/assignees", get(list_assignees))
        .route(
            "/api/tickets/{id}",
            get(get_ticket).patch(update_ticket).delete(delete_ticket),
        )
        .route("/api/tickets/{id}/details", get(get_ticket_details))
        .route("/api/tickets/{id}/comments", post(create_comment))
        .route(
            "/api/tickets/{id}/comments/{comment_id}",
            patch(update_comment).delete(delete_comment),
        )
        .route("/api/tickets/{id}/work-logs", post(create_work_log))
        .route(
            "/api/tickets/{id}/work-logs/{log_id}",
            patch(update_work_log).delete(delete_work_log),
        )
        .route("/api/tickets/{id}/attachments", post(create_attachment))
        .route(
            "/api/tickets/{id}/attachments/{att_id}",
            delete(delete_attachment),
        )
        .route("/api/tickets/{id}/vote", post(toggle_vote))
        .route("/api/tickets/{id}/watch", post(toggle_watch))
        .fallback_service(ServeEmbed::<FrontendAssets>::with_parameters(
            Some("index.html".to_owned()),
            FallbackBehavior::Ok,
            Some("index.html".to_owned()),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
            ),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(DefaultBodyLimit::max(8 * 1024)) // Reject payloads > 8 KB
        .with_state(state);

    let prune = move || {
        settings_for_prune.retain_recent();
    };

    (app, prune)
}
