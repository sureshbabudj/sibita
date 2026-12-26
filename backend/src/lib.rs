pub mod auth;
pub mod config;
pub mod db;
pub mod error;
pub mod models;
pub mod notifier;
pub mod routes;

use axum::{
    extract::DefaultBodyLimit,
    http::{header, Method},
    routing::{get, patch, post},
    Router,
};
use axum_embed::{FallbackBehavior, ServeEmbed};
use notifier::Notifier;
use routes::{
    health::health,
    ingest::ingest_ticket,
    kinds::{
        create_global_kind, create_project_kind, delete_global_kind, delete_project_kind,
        list_global_kinds, list_project_kinds, update_global_kind, update_project_kind,
    },
    projects::{
        create_project, delete_project, get_project, list_projects, update_project,
        update_project_statuses,
    },
    statuses::{
        create_global_status, create_project_status, delete_global_status, delete_project_status,
        list_global_statuses, list_project_statuses, update_global_status, update_project_status,
    },
    tickets::{delete_ticket, list_tickets, update_ticket},
};
use rust_embed::RustEmbed;
use sqlx::SqlitePool;
use std::sync::Arc;
use tower_governor::{
    governor::GovernorConfigBuilder, key_extractor::SmartIpKeyExtractor, GovernorLayer,
};
use tower_http::cors::{Any, CorsLayer};

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub notifier: Notifier,
    pub admin_secret: String,
    pub app_ingest_key: String,
}

#[derive(RustEmbed, Clone)]
#[folder = "frontend_dist/"]
struct FrontendAssets;

pub fn build_app(state: Arc<AppState>) -> (Router, impl Fn() + Send + Sync + 'static) {
    // Rate-limit /ingest: 1 request per 120s per IP, burst of 3.
    // shortcut: SmartIpKeyExtractor trusts proxy headers; restrict/replace if exposed directly without a reverse proxy.
    let governor_conf = Arc::new(
        GovernorConfigBuilder::default()
            .per_second(120)
            .burst_size(3)
            .key_extractor(SmartIpKeyExtractor)
            .finish()
            .expect("valid governor config"),
    );

    // Only public /ingest accepts cross-origin requests from landing pages.
    let ingest_cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::POST, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::HeaderName::from_static("x-app-key"),
        ]);

    // Keep CorsLayer outside GovernorLayer so OPTIONS preflights are not rate-limited.
    let ingest_route = Router::new()
        .route(
            "/ingest",
            post(ingest_ticket).layer(GovernorLayer::new(Arc::clone(&governor_conf))),
        )
        .layer(ingest_cors);

    let app = Router::new()
        .route("/health", get(health))
        .merge(ingest_route)
        .route("/api/projects", get(list_projects).post(create_project))
        .route(
            "/api/projects/{id}",
            get(get_project)
                .patch(update_project)
                .delete(delete_project),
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
        .route("/api/tickets", get(list_tickets))
        .route(
            "/api/tickets/{id}",
            patch(update_ticket).delete(delete_ticket),
        )
        .fallback_service(ServeEmbed::<FrontendAssets>::with_parameters(
            Some("index.html".to_owned()),
            FallbackBehavior::Ok,
            Some("index.html".to_owned()),
        ))
        .layer(DefaultBodyLimit::max(8 * 1024)) // Reject payloads > 8 KB
        .with_state(state);

    let prune = move || {
        governor_conf.limiter().retain_recent();
        governor_conf.limiter().shrink_to_fit();
    };

    (app, prune)
}
