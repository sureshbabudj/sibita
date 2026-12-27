use sibita::{
    auth,
    build_app,
    config::Config,
    db,
    notifier::Notifier,
    settings::{AppSettings, RuntimeSettings},
    AppState,
};
use std::{net::SocketAddr, sync::Arc, time::Duration};
use tokio::sync::Semaphore;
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

    let pools = db::init_pools(&cfg.database_url).await;
    let password_hash_limit = Arc::new(Semaphore::new(1));

    if let Some(admin) = cfg.bootstrap_admin {
        let email = auth::canonical_email(&admin.email)
            .unwrap_or_else(|e| panic!("Invalid BOOTSTRAP_ADMIN_EMAIL: {e}"));
        let username = auth::clean_username(&admin.username)
            .unwrap_or_else(|e| panic!("Invalid BOOTSTRAP_ADMIN_USERNAME: {e}"));
        auth::validate_password(&admin.password)
            .unwrap_or_else(|e| panic!("Invalid BOOTSTRAP_ADMIN_PASSWORD: {e}"));

        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
            .fetch_one(&pools.read)
            .await
            .expect("Failed to check existing users");

        if count == 0 {
            let password_hash =
                auth::hash_password(Arc::clone(&password_hash_limit), admin.password)
                    .await
                    .expect("Failed to hash BOOTSTRAP_ADMIN_PASSWORD");

            let mut tx = db::begin_immediate(&pools.write)
                .await
                .expect("Failed to begin bootstrap transaction");
            let (tx_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
                .fetch_one(&mut *tx)
                .await
                .expect("Failed to re-check existing users");
            if tx_count == 0 {
                let uid = sqlx::query(
                    "INSERT INTO users (email, username, password_hash, is_active, is_superadmin, created_at)
                     VALUES (?, ?, ?, 1, 1, ?)",
                )
                .bind(&email)
                .bind(&username)
                .bind(&password_hash)
                .bind(auth::unix_now())
                .execute(&mut *tx)
                .await
                .expect("Failed to insert bootstrap superadmin")
                .last_insert_rowid();

                sibita::audit::record(
                    &mut *tx,
                    sibita::audit::AuditEntry {
                        actor_user_id: Some(uid),
                        target_user_id: Some(uid),
                        project_id: None,
                        action: "user.bootstrap_superadmin",
                        outcome: sibita::audit::AuditOutcome::Allowed,
                        request_id: None,
                        detail: None,
                    },
                )
                .await
                .expect("Failed to record bootstrap audit event");
                tx.commit()
                    .await
                    .expect("Failed to commit bootstrap transaction");
                tracing::info!(
                    user_id = uid,
                    email = %email,
                    "bootstrapped initial superadmin; remove all BOOTSTRAP_ADMIN_* vars from env"
                );
            } else {
                tx.rollback().await.ok();
            }
        } else {
            tracing::info!("skipping bootstrap admin; users already exist");
        }
    }

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .pool_max_idle_per_host(1)
        .pool_idle_timeout(Duration::from_secs(30))
        .build()
        .expect("Failed to build HTTP client");

    let (notifier, notifier_task) = Notifier::spawn(cfg.discord_webhook, http, pools.read.clone());
    notifier.refresh_active(&pools.read).await;

    // Precompute dummy hash once at startup using the exact same Argon2id params.
    let dummy_password_hash = auth::compute_dummy_hash();
    let default_settings =
        AppSettings::from_defaults(cfg.ingest_rate_period_seconds, cfg.ingest_rate_burst_size);
    let settings = RuntimeSettings::load_from_db(&pools.read, default_settings).await;

    let state = Arc::new(AppState {
        write_db: pools.write.clone(),
        read_db: pools.read.clone(),
        notifier,
        app_ingest_key: cfg.app_ingest_key,
        cookie_secure: cfg.cookie_secure,
        allowed_origins: cfg.allowed_origins,
        trust_proxy_headers: cfg.trust_proxy_headers,
        password_hash_limit,
        dummy_password_hash,
        settings,
    });

    let (app, prune_limiter) = build_app(Arc::clone(&state));

    // Periodically evict stale rate-limiter entries, expired auth rows, and optional old tickets.
    let maintenance_pool = pools.write.clone();
    let retention_days = cfg.retention_days;
    let audit_retention_days = cfg.audit_retention_days;
    let maintenance_task = tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(300));
        loop {
            interval.tick().await;
            prune_limiter();
            if let Err(err) = db::prune_expired_auth(&maintenance_pool, audit_retention_days).await
            {
                tracing::warn!(error = %err, "failed to prune expired auth/audit rows");
            }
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

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .unwrap_or_else(|e| panic!("Failed to bind port {port}: {e}"));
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
    pools.read.close().await;
    pools.write.close().await;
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
