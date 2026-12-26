DROP TABLE IF EXISTS tickets;

CREATE TABLE apps (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    inherit_global_kinds INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE kinds (
    id INTEGER PRIMARY KEY,
    app_id INTEGER REFERENCES apps(id) ON DELETE CASCADE, -- NULL = global
    name TEXT NOT NULL COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- SQLite treats NULLs as distinct in UNIQUE constraints; partial indexes enforce uniqueness per scope.
CREATE UNIQUE INDEX idx_kinds_global_name
    ON kinds(name) WHERE app_id IS NULL;
CREATE UNIQUE INDEX idx_kinds_app_name
    ON kinds(app_id, name) WHERE app_id IS NOT NULL;

CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE RESTRICT,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    priority TEXT NOT NULL DEFAULT 'normal',
    priority_rank INTEGER NOT NULL DEFAULT 2,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_tickets_filter ON tickets(app_id, status, priority_rank, id DESC);
CREATE INDEX idx_tickets_dedup ON tickets(app_id, created_at);

INSERT INTO kinds (app_id, name) VALUES
    (NULL, 'waitlist_ios'),
    (NULL, 'waitlist_android'),
    (NULL, 'bug'),
    (NULL, 'feedback');
