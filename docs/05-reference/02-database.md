---
title: Database Reference
section: Reference
slug: reference/database
order: 2
---

# Database Reference

Sibita uses SQLite with SQLx migrations and WAL journaling.

## Migration Timeline

| Migration | Change |
| --- | --- |
| `0001_initial.sql` | Projects, kinds, statuses, project configuration, and tickets |
| `0002_auth.sql` | Users, sessions, invitations, memberships, and audit |
| `0003_issue_details.sql` | Comments, work logs, attachments, votes, watchers, and history |
| `0004_ticket_title_description.sql` | Adds title and renames description |
| `0005_integrations.sql` | Adds `global_integrations` and `project_integrations` |
| `0006_app_settings.sql` | Adds single-row `app_settings` for live runtime settings |
| `0007_password_resets.sql` | Adds password reset tokens |
| `0008_project_ingest_keys.sql` | Adds `project_ingest_keys` |

## Core Tables

| Table | Purpose |
| --- | --- |
| `projects` | Project identity |
| `kinds` | Global and project-local kinds |
| `statuses` | Global and project-local statuses |
| `project_global_kinds` | Enabled global kinds for a project |
| `project_statuses` | Enabled statuses and unique weights |
| `tickets` | Issue records |
| `users` | User accounts |
| `sessions` | Revocable opaque sessions |
| `invitations` | Pending project invitations |
| `project_members` | User roles in projects |
| `audit_events` | Administrative and security audit history |
| `global_integrations` | Global notification provider settings |
| `project_integrations` | Per-project integration mode (`inherit`, `override`, `disabled`) |
| `project_ingest_keys` | Up to two ingest keys per project with last-used time |
| `app_settings` | Single-row (`id = 1`) runtime limits, TTLs, and timeouts |

## Ticket Detail Tables

| Table | Purpose |
| --- | --- |
| `ticket_comments` | Issue discussions |
| `ticket_work_logs` | Minutes and notes |
| `ticket_attachments` | External URLs |
| `ticket_votes` | Unique user votes |
| `ticket_watchers` | Unique user subscriptions |
| `ticket_history` | Field change history |

## Foreign-Key Behavior

| Relationship | Behavior |
| --- | --- |
| Ticket project | `RESTRICT` |
| Ticket kind | `RESTRICT` |
| Ticket status | `RESTRICT` |
| Ticket assignee | `SET NULL` |
| Project kinds and statuses | Cascade with project |
| Ticket collaboration | Cascade with ticket |
| Session and membership | Cascade with user/project |
| Audit event | No foreign keys |

## SQLite Pragmas

Each SQLx connection enables:

- Foreign keys.
- WAL journal mode.
- Normal synchronous mode.
- A busy timeout.
- A bounded page cache.
- A journal-size limit.

Writes use explicit `BEGIN IMMEDIATE` transactions where mutation atomicity is required.

## Pools

| Pool | Configuration |
| --- | --- |
| Writer | `max_connections = 1` |
| Reader | `read_only = true`, default 2 or 4 connections |

Override the reader pool with `READ_DB_MAX_CONNECTIONS`.
