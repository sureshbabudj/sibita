CREATE TABLE statuses (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    default_weight INTEGER NOT NULL
);

INSERT INTO statuses (id, name, default_weight) VALUES
    (1, 'New', 0),
    (2, 'In Progress', 1),
    (3, 'Review', 2),
    (4, 'Done', 3),
    (5, 'Rejected', 4),
    (6, 'Backlog', 5);

CREATE TABLE app_statuses (
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    status_id INTEGER NOT NULL REFERENCES statuses(id) ON DELETE RESTRICT,
    weight INTEGER NOT NULL,
    PRIMARY KEY (app_id, status_id),
    UNIQUE (app_id, weight)
);

-- Enable default New / In Progress / Done workflow on any existing apps.
INSERT INTO app_statuses (app_id, status_id, weight)
SELECT id, 1, 0 FROM apps
UNION ALL
SELECT id, 2, 1 FROM apps
UNION ALL
SELECT id, 4, 3 FROM apps;

-- Rebuild tickets with real status_id FK while preserving any existing rows.
CREATE TABLE tickets_new (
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

INSERT INTO tickets_new (id, app_id, kind_id, status_id, name, email, message, priority, priority_rank, created_at)
SELECT
    id,
    app_id,
    kind_id,
    CASE status
        WHEN 'in_progress' THEN 2
        WHEN 'done' THEN 4
        ELSE 1
    END,
    name,
    email,
    message,
    priority,
    priority_rank,
    created_at
FROM tickets;

DROP TABLE tickets;
ALTER TABLE tickets_new RENAME TO tickets;

CREATE INDEX idx_tickets_filter ON tickets(app_id, status_id, priority_rank, id DESC);
CREATE INDEX idx_tickets_dedup ON tickets(app_id, created_at);
