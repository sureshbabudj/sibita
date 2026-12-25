use serde::{Deserialize, Serialize};
use sqlx::{sqlite::SqlitePoolOptions, FromRow, SqlitePool};
use std::time::Duration;

#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub struct Ticket {
    pub id: i64,
    pub app: String,
    pub kind: String, // "waitlist_ios", "waitlist_android", "bug", "feedback"
    pub name: String,
    pub email: String,
    pub message: String,
    pub status: String,   // "new", "in_progress", "done"
    pub priority: String, // "low", "normal", "high"
    pub created_at: String,
}

pub async fn init_db(db_url: &str) -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .acquire_timeout(Duration::from_secs(5))
        .connect(db_url)
        .await
        .expect("Failed to connect to SQLite");

    // Cap SQLite page cache to 4MB and enable WAL for fast concurrent reads/writes
    sqlx::query(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA cache_size = -4000;
         PRAGMA busy_timeout = 5000;",
    )
    .execute(&pool)
    .await
    .expect("Failed to configure SQLite PRAGMAs");

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS tickets (
            id INTEGER PRIMARY KEY,
            app TEXT NOT NULL,
            kind TEXT NOT NULL,
            name TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            message TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'new',
            priority TEXT NOT NULL DEFAULT 'normal',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_tickets_filter ON tickets(app, status, priority, id DESC);",
    )
    .execute(&pool)
    .await
    .expect("Failed to create tables");

    pool
}
