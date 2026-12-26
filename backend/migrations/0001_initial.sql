-- Initial Sibita schema with projects, unified global/project-scoped kinds & statuses, and tickets.

CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE kinds (
    id INTEGER PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, -- NULL = global
    name TEXT NOT NULL COLLATE NOCASE,
    key TEXT NOT NULL COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- SQLite treats NULLs as distinct in UNIQUE constraints; partial indexes enforce uniqueness per scope.
CREATE UNIQUE INDEX idx_kinds_global_name  ON kinds(name) WHERE project_id IS NULL;
CREATE UNIQUE INDEX idx_kinds_global_key   ON kinds(key)  WHERE project_id IS NULL;
CREATE UNIQUE INDEX idx_kinds_project_name ON kinds(project_id, name) WHERE project_id IS NOT NULL;
CREATE UNIQUE INDEX idx_kinds_project_key  ON kinds(project_id, key)  WHERE project_id IS NOT NULL;

INSERT INTO kinds (project_id, name, key) VALUES
    (NULL, 'Bug', 'bug'),
    (NULL, 'Feedback', 'feedback'),
    (NULL, 'Feature Request', 'feature'),
    (NULL, 'Improvement', 'improvement'),
    (NULL, 'Question', 'question'),
    (NULL, 'Support', 'support'),
    (NULL, 'Task', 'task'),
    (NULL, 'Waitlist', 'waitlist');

CREATE TABLE statuses (
    id INTEGER PRIMARY KEY,
    project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, -- NULL = global
    name TEXT NOT NULL COLLATE NOCASE,
    key TEXT NOT NULL COLLATE NOCASE,
    default_weight INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX idx_statuses_global_name  ON statuses(name) WHERE project_id IS NULL;
CREATE UNIQUE INDEX idx_statuses_global_key   ON statuses(key)  WHERE project_id IS NULL;
CREATE UNIQUE INDEX idx_statuses_project_name ON statuses(project_id, name) WHERE project_id IS NOT NULL;
CREATE UNIQUE INDEX idx_statuses_project_key  ON statuses(project_id, key)  WHERE project_id IS NOT NULL;

INSERT INTO statuses (id, project_id, name, key, default_weight) VALUES
    (1, NULL, 'New', 'new', 0),
    (2, NULL, 'In Progress', 'in_progress', 1),
    (3, NULL, 'Review', 'review', 2),
    (4, NULL, 'Done', 'done', 3),
    (5, NULL, 'Rejected', 'rejected', 4),
    (6, NULL, 'Backlog', 'backlog', 5);

CREATE TABLE project_global_kinds (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE CASCADE,
    PRIMARY KEY (project_id, kind_id)
);

CREATE TABLE project_statuses (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    status_id INTEGER NOT NULL REFERENCES statuses(id) ON DELETE RESTRICT,
    weight INTEGER NOT NULL,
    PRIMARY KEY (project_id, status_id),
    UNIQUE (project_id, weight)
);

CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE RESTRICT,
    status_id INTEGER NOT NULL REFERENCES statuses(id) ON DELETE RESTRICT,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'normal',
    priority_rank INTEGER NOT NULL DEFAULT 2,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_tickets_filter ON tickets(project_id, status_id, priority_rank, id DESC);
CREATE INDEX idx_tickets_dedup ON tickets(project_id, created_at);
