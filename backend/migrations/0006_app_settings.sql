CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    ingest_rate_period_seconds INTEGER NOT NULL DEFAULT 6,
    ingest_rate_burst_size INTEGER NOT NULL DEFAULT 10,
    ingest_dedupe_minutes INTEGER NOT NULL DEFAULT 5,
    session_ttl_days INTEGER NOT NULL DEFAULT 7,
    invite_ttl_days INTEGER NOT NULL DEFAULT 7,
    login_rate_max_per_min INTEGER NOT NULL DEFAULT 10,
    max_list_limit INTEGER NOT NULL DEFAULT 500,
    webhook_timeout_secs INTEGER NOT NULL DEFAULT 10,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
