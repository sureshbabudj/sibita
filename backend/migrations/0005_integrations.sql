-- Integration defaults and per-project overrides.
-- config_json stores provider-specific settings. Secrets remain server-side.

CREATE TABLE global_integrations (
    provider TEXT NOT NULL PRIMARY KEY
        CHECK (provider IN ('discord', 'slack', 'webhook', 'email')),
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    config_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE project_integrations (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    provider TEXT NOT NULL
        CHECK (provider IN ('discord', 'slack', 'webhook', 'email')),
    mode TEXT NOT NULL DEFAULT 'inherit'
        CHECK (mode IN ('inherit', 'override', 'disabled')),
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    config_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (project_id, provider)
);
