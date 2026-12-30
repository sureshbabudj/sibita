---
title: Data Model
section: Architecture
slug: architecture/data-model
order: 5
---

# Data Model

The schema is SQLite and is applied through immutable SQLx migrations.

## Core Relationships

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : has
    USERS ||--o{ PROJECT_MEMBERS : belongs
    PROJECTS ||--o{ PROJECT_MEMBERS : has
    PROJECTS ||--o{ TICKETS : contains
    PROJECTS ||--o{ PROJECT_INGEST_KEYS : accepts
    PROJECTS ||--o{ PROJECT_STATUSES : configures
    PROJECTS ||--o{ PROJECT_GLOBAL_KINDS : enables
    STATUSES ||--o{ PROJECT_STATUSES : referenced
    KINDS ||--o{ PROJECT_GLOBAL_KINDS : referenced
    KINDS ||--o{ TICKETS : classifies
    STATUSES ||--o{ TICKETS : state
    USERS o|--o{ TICKET_ASSIGNEES : assigned
    TICKETS ||--o{ TICKET_COMMENTS : has
    TICKETS ||--o{ TICKET_WORK_LOGS : has
    TICKETS ||--o{ TICKET_ATTACHMENTS : has
    TICKETS ||--o{ TICKET_VOTES : has
    TICKETS ||--o{ TICKET_WATCHERS : has
    TICKETS ||--o{ TICKET_HISTORY : records
```

## Tables by Migration

| Migration | Primary tables |
| --- | --- |
| `0001_initial.sql` | `projects`, `kinds`, `statuses`, project configuration, `tickets` |
| `0002_auth.sql` | `users`, `sessions`, `invitations`, `project_members`, `audit_events` |
| `0003_issue_details.sql` | comments, work logs, attachments, votes, watchers, history |
| `0004_ticket_title_description.sql` | Adds `title` and renames `message` to `description` |
| `0005_integrations.sql` | `global_integrations`, `project_integrations` |
| `0006_app_settings.sql` | `app_settings` |
| `0007_password_resets.sql` | password reset tokens |
| `0008_project_ingest_keys.sql` | `project_ingest_keys` |

## Key Rules

- Kind and status names and keys are unique within global or project scope.
- Project status weights are unique within a project.
- Project and kind foreign keys protect ticket integrity.
- Kind and status deletion is rejected or cascades according to the relationship and ticket dependency.
- `audit_events` intentionally has no foreign keys.
- Ticket history and collaboration tables use cascade delete for issue-owned rows.

See [Database reference](../05-reference/02-database.md).
