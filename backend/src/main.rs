mod db;
mod handlers;

use axum::{
    extract::DefaultBodyLimit,
    routing::{get, patch, post},
    Router,
};
use axum_embed::ServeEmbed;
use handlers::{delete_ticket, ingest_ticket, list_tickets, update_ticket, AppState};
use rust_embed::RustEmbed;
use std::{env, net::SocketAddr, sync::Arc, time::Duration};
use tower_governor::{
    governor::GovernorConfigBuilder, key_extractor::SmartIpKeyExtractor, GovernorLayer,
};
use tower_http::cors::{Any, CorsLayer};

#[derive(RustEmbed, Clone)]
#[folder = "frontend_dist/"]
struct FrontendAssets;

// Limit to 2 worker threads so baseline memory stays ultra-small (~10 MB)
#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() {
    dotenvy::from_filename("../.env").ok();
    dotenvy::dotenv().ok();
    let db_url = env::var("DATABASE_URL").unwrap_or_else(|_| "sqlite:tickets.db?mode=rwc".into());
    let discord_webhook = env::var("DISCORD_WEBHOOK_URL").unwrap_or_default();
    let admin_secret = env::var("ADMIN_SECRET").expect("ADMIN_SECRET must be set");
    let app_ingest_key = env::var("APP_INGEST_KEY").expect("APP_INGEST_KEY must be set");

    let pool = db::init_db(&db_url).await;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();

    let state = Arc::new(AppState {
        db: pool,
        discord_webhook,
        admin_secret,
        app_ingest_key,
        http,
    });

    // Rate-limit /ingest: 1 request per 120s per IP, burst of 3
    let governor_conf = GovernorConfigBuilder::default()
        .per_second(120)
        .burst_size(3)
        .key_extractor(SmartIpKeyExtractor)
        .finish()
        .unwrap();

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route(
            "/ingest",
            post(ingest_ticket).layer(GovernorLayer::new(governor_conf)),
        )
        .route("/api/tickets", get(list_tickets))
        .route(
            "/api/tickets/{id}",
            patch(update_ticket).delete(delete_ticket),
        )
        .fallback_service(ServeEmbed::<FrontendAssets>::new())
        .layer(DefaultBodyLimit::max(8 * 1024)) // Reject payloads > 8 KB
        .layer(cors)
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], 8080));
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    println!("Sibita listening on http://{}", addr);

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
    .unwrap();
}
