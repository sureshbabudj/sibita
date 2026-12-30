-- Per-project ingest keys. Stored in plain text so project owners can reveal and copy them.
-- A project holds at most two (current + previous) so keys can be rotated without downtime.

CREATE TABLE project_ingest_keys (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    secret TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT
);

CREATE INDEX idx_project_ingest_keys_project ON project_ingest_keys(project_id);
