use sibita::{build_app, config::Config, db, notifier::Notifier, AppState};
use std::{net::SocketAddr, sync::Arc, time::Duration};
use tracing_subscriber::EnvFilter;

// Single-threaded runtime minimizes RAM/CPU overhead inside strict container limits (0.5 CPU, 80 MB).
#[tokio::main(flavor = "current_thread")]
async fn main() {
    dotenvy::from_filename("../.env").ok();
    dotenvy::dotenv().ok();

    let env_filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt()
        .compact()
        .with_env_filter(env_filter)
        .init();

    let cfg = Config::from_env().unwrap_or_else(|err| panic!("Invalid configuration: {err}"));

    let pool = db::init_db(&cfg.database_url).await;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .pool_max_idle_per_host(1)
        .pool_idle_timeout(Duration::from_secs(30))
        .build()
        .expect("Failed to build HTTP client");

    let (notifier, notifier_task) = Notifier::spawn(cfg.discord_webhook, http);

    let state = Arc::new(AppState {
        db: pool.clone(),
        notifier,
        admin_secret: cfg.admin_secret,
        app_ingest_key: cfg.app_ingest_key,
    });

    let (app, prune_limiter) = build_app(Arc::clone(&state));

    // Periodically evict stale IP entries and optionally prune expired tickets.
    let maintenance_pool = pool.clone();
    let retention_days = cfg.retention_days;
    let maintenance_task = tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(300));
        loop {
            interval.tick().await;
            prune_limiter();
            if let Some(days) = retention_days {
                match db::prune_old_tickets(&maintenance_pool, days).await {
                    Ok(deleted) if deleted > 0 => {
                        tracing::info!(deleted, retention_days = days, "pruned old tickets");
                    }
                    Err(err) => {
                        tracing::warn!(error = %err, "failed to prune old tickets");
                    }
                    Ok(_) => {}
                }
            }
        }
    });

    let addr = SocketAddr::from(([0, 0, 0, 0], 8080));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind port 8080");
    tracing::info!(%addr, "Sibita listening");

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .expect("Server error");

    maintenance_task.abort();
    // Drop our AppState reference so the notifier channel closes and drains queued messages.
    drop(state);
    if let Some(handle) = notifier_task {
        let _ = handle.await;
    }
    pool.close().await;
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("Failed to install Ctrl+C handler");
    };

    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("Failed to install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }
    tracing::info!("shutdown signal received, draining server");
}
