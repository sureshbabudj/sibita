-- Snapshot dependent tables so rebuild works cleanly with PRAGMA foreign_keys = ON.
CREATE TEMP TABLE _bak_tickets AS SELECT * FROM tickets;
CREATE TEMP TABLE _bak_app_global_kinds AS SELECT * FROM app_global_kinds;
CREATE TEMP TABLE _bak_app_statuses AS SELECT * FROM app_statuses;

DROP TABLE tickets;
DROP TABLE app_global_kinds;
DROP TABLE app_statuses;

CREATE TEMP TABLE _bak_kinds AS SELECT * FROM kinds;
CREATE TEMP TABLE _bak_statuses AS SELECT * FROM statuses;

DROP TABLE kinds;
DROP TABLE statuses;

-- Unified kinds: id, app_id (NULL = global), name (label), key (unique per scope).
CREATE TABLE kinds (
    id INTEGER PRIMARY KEY,
    app_id INTEGER REFERENCES apps(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    key TEXT NOT NULL COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX idx_kinds_global_name ON kinds(name) WHERE app_id IS NULL;
CREATE UNIQUE INDEX idx_kinds_global_key  ON kinds(key)  WHERE app_id IS NULL;
CREATE UNIQUE INDEX idx_kinds_app_name    ON kinds(app_id, name) WHERE app_id IS NOT NULL;
CREATE UNIQUE INDEX idx_kinds_app_key     ON kinds(app_id, key)  WHERE app_id IS NOT NULL;

INSERT INTO kinds (id, app_id, name, key, created_at)
SELECT
    id,
    app_id,
    CASE lower(name)
        WHEN 'bug' THEN 'Bug'
        WHEN 'feature' THEN 'Feature Request'
        WHEN 'improvement' THEN 'Improvement'
        WHEN 'feedback' THEN 'Feedback'
        WHEN 'question' THEN 'Question'
        WHEN 'support' THEN 'Support'
        WHEN 'task' THEN 'Task'
        WHEN 'waitlist' THEN 'Waitlist'
        WHEN 'waitlist_ios' THEN 'iOS Waitlist'
        WHEN 'waitlist_android' THEN 'Android Waitlist'
        ELSE name
    END,
    lower(trim(name)),
    created_at
FROM _bak_kinds;

-- Unified statuses: id, app_id (NULL = global), name (label), key, default_weight.
CREATE TABLE statuses (
    id INTEGER PRIMARY KEY,
    app_id INTEGER REFERENCES apps(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    key TEXT NOT NULL COLLATE NOCASE,
    default_weight INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX idx_statuses_global_name ON statuses(name) WHERE app_id IS NULL;
CREATE UNIQUE INDEX idx_statuses_global_key  ON statuses(key)  WHERE app_id IS NULL;
CREATE UNIQUE INDEX idx_statuses_app_name    ON statuses(app_id, name) WHERE app_id IS NOT NULL;
CREATE UNIQUE INDEX idx_statuses_app_key     ON statuses(app_id, key)  WHERE app_id IS NOT NULL;

INSERT INTO statuses (id, app_id, name, key, default_weight)
SELECT
    id,
    NULL,
    name,
    lower(replace(trim(name), ' ', '_')),
    default_weight
FROM _bak_statuses;

CREATE TABLE app_global_kinds (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE CASCADE,
    PRIMARY KEY (app_id, kind_id)
);

INSERT INTO app_global_kinds (app_id, kind_id)
SELECT app_id, kind_id FROM _bak_app_global_kinds;

CREATE TABLE app_statuses (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    status_id INTEGER NOT NULL REFERENCES statuses(id) ON DELETE RESTRICT,
    weight INTEGER NOT NULL,
    PRIMARY KEY (app_id, status_id),
    UNIQUE (app_id, weight)
);

INSERT INTO app_statuses (app_id, status_id, weight)
SELECT app_id, status_id, weight FROM _bak_app_statuses;

CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE RESTRICT,
    status_id INTEGER NOT NULL REFERENCES statuses(id) ON DELETE RESTRICT,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'normal',
    priority_rank INTEGER NOT NULL DEFAULT 2,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO tickets (id, app_id, kind_id, status_id, name, email, message, priority, priority_rank, created_at)
SELECT id, app_id, kind_id, status_id, name, email, message, priority, priority_rank, created_at
FROM _bak_tickets;

CREATE INDEX idx_tickets_filter ON tickets(app_id, status_id, priority_rank, id DESC);
CREATE INDEX idx_tickets_dedup ON tickets(app_id, created_at);

DROP TABLE _bak_tickets;
DROP TABLE _bak_app_global_kinds;
DROP TABLE _bak_app_statuses;
DROP TABLE _bak_kinds;
DROP TABLE _bak_statuses;
