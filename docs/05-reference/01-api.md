---
title: HTTP API
section: Reference
slug: reference/api
order: 1
---

# HTTP API

All `/api/*` routes use JSON. Cookie-authenticated mutations require an exact allowed `Origin`. Public `/ingest` uses `x-app-key`.

## Authentication

| Method | Path | Purpose | Access |
| --- | --- | --- | --- |
| `POST` | `/api/auth/login` | Create session | Public |
| `POST` | `/api/auth/logout` | Revoke current session | Authenticated |
| `POST` | `/api/auth/logout-all` | Revoke all user sessions | Authenticated |
| `GET` | `/api/auth/me` | Current user and memberships | Authenticated |
| `PATCH` | `/api/auth/me` | Update username or email | Authenticated |
| `DELETE` | `/api/auth/me` | Delete own account | Authenticated |
| `POST` | `/api/auth/password` | Change password | Authenticated |
| `POST` | `/api/auth/forgot-password` | Request a password reset email via global SMTP (`202` uniform; `503` if global SMTP unset) | Public |
| `POST` | `/api/auth/reset-password` | Reset password using single-use token and revoke all sessions (`204`) | Public |

## Users and Audit

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/users` | List users |
| `PATCH` | `/api/users/{id}` | Update user |
| `DELETE` | `/api/users/{id}` | Delete user |
| `POST` | `/api/users/{id}/disable` | Disable user |
| `POST` | `/api/users/{id}/enable` | Enable user |
| `PATCH` | `/api/users/{id}/superadmin` | Grant or revoke superadmin |
| `GET` | `/api/audit?limit=100` | Recent audit events |

These routes require superadmin scope.

## Global Settings

| Method | Path | Purpose | Access |
| --- | --- | --- | --- |
| `GET` | `/api/settings` | Read active global runtime settings | Superadmin |
| `PUT` | `/api/settings` | Persist and hot-reload global settings | Superadmin |

Valid ranges: `ingest_rate_period_seconds` (`1..=3600`), `ingest_rate_burst_size` (`1..=1000`), `ingest_dedupe_minutes` (`0..=1440`, `0` disables), `session_ttl_days` (`1..=90`), `invite_ttl_days` (`1..=90`), `login_rate_max_per_min` (`1..=1000`), `max_list_limit` (`10..=5000`), `webhook_timeout_secs` (`1..=60`).

## Projects and Membership

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/api/projects` | List or create projects |
| `GET` | `/api/projects/cards` | Paginated project cards with aggregated ticket counts, health, and member samples |
| `GET`, `PATCH`, `DELETE` | `/api/projects/{id}` | Read, update, or delete project |
| `GET`, `POST` | `/api/projects/{id}/members` | List or add project members (`Role::Owner`) |
| `GET` | `/api/projects/{id}/members/search` | Paginated active member search (`q` ≥ 2 chars, `limit` 1–50 default 10, `offset`; `Role::Viewer`) |
| `PATCH`, `DELETE` | `/api/projects/{project_id}/members/{user_id}` | Change or remove member |
| `GET`, `POST` | `/api/projects/{project_id}/invitations` | List or create invitations |
| `DELETE` | `/api/projects/{project_id}/invitations/{invite_id}` | Revoke invitation |

`GET /api/projects/cards` accepts `limit` (default `10`, `1..=50`), `offset` (default `0`), `q` (name/ID filter), and `recent_ids` (comma-separated project IDs ordered first). Returns `{ items, total, has_more, portfolio }`.

`POST /api/projects/{project_id}/invitations` sends a branded invitation email when project override or global SMTP is configured (ignoring `project_integrations.enabled`). Responses include `email_sent`: when `true`, `invite_token` is omitted; when `false` (no SMTP configured or delivery failed), `invite_token` is returned for manual copying.

Invitation redemption routes:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/invitations/preview` | Preview an invitation by token |
| `POST` | `/api/invitations/accept` | Accept an invitation |

## Integrations

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/integrations` | List global connection defaults (Discord, Slack, webhook URLs, SMTP); `enabled` reflects whether credentials are configured |
| `PUT` | `/api/integrations/{provider}` | Update global connection defaults (`enabled` is derived from non-empty credentials) |
| `GET` | `/api/projects/{project_id}/integrations` | List effective project settings (merges global credentials with project rules/branding on `inherit`; normalizes legacy `disabled` to `inherit` + `enabled: false`) |
| `PUT` | `/api/projects/{project_id}/integrations/{provider}` | Save project `enabled` (`On`/`Off`), connection mode (`inherit` or `override`), rules, and branding |
| `POST` | `/api/projects/{project_id}/integrations/{provider}/test` | Send a test notification (works in both `inherit` and `override` modes) |

## Kinds and Statuses

| Method | Path | Purpose |
| --- | --- | --- |
| `GET`, `POST` | `/api/kinds` | Global kinds |
| `PATCH`, `DELETE` | `/api/kinds/{id}` | Update or delete global kind |
| `GET`, `POST` | `/api/projects/{project_id}/kinds` | Project kinds |
| `PATCH`, `DELETE` | `/api/projects/{project_id}/kinds/{kind_id}` | Update or delete project kind |
| `GET`, `POST` | `/api/statuses` | Global statuses |
| `PATCH`, `DELETE` | `/api/statuses/{id}` | Update or delete global status |
| `GET`, `POST` | `/api/projects/{project_id}/statuses` | Project statuses |
| `PUT` | `/api/projects/{project_id}/statuses` | Replace enabled project statuses |
| `PATCH`, `DELETE` | `/api/projects/{project_id}/statuses/{status_id}` | Update or delete project status |

## Tickets

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/tickets` | List accessible tickets |
| `GET` | `/api/tickets/counts` | Return `{ all, triage, mine, open_by_project }` SQL counts |
| `POST` | `/api/tickets` | Create ticket |
| `GET`, `PATCH`, `DELETE` | `/api/tickets/{id}` | Read, update, or delete ticket |
| `GET` | `/api/tickets/{id}/details` | Comments, logs, attachments, history, votes, and watches |
| `POST`, `PATCH`, `DELETE` | `/api/tickets/{id}/comments/{comment_id?}` | Comment lifecycle |
| `POST`, `PATCH`, `DELETE` | `/api/tickets/{id}/work-logs/{log_id?}` | Work-log lifecycle |
| `POST`, `DELETE` | `/api/tickets/{id}/attachments/{att_id?}` | URL attachment lifecycle |
| `POST` | `/api/tickets/{id}/vote` | Toggle current-user vote |
| `POST` | `/api/tickets/{id}/watch` | Toggle current-user watch |

## Ticket Filters

`GET /api/tickets` accepts:

| Query | Type | Purpose |
| --- | --- | --- |
| `project_id` | integer | Restrict to project |
| `kind_id` | integer | Restrict to kind |
| `status_id` | integer | Restrict to status |
| `assignee_id` | integer | Restrict to assigned user |
| `priority` | `low`, `normal`, `high` | Restrict to priority |
| `q` | text | Every word (up to 5) must appear in the title, description, reporter name or email, or labels. A number also matches the ID; `#42` matches only ID 42. Case-insensitive for ASCII |
| `before_id` | integer | Only IDs lower than this |
| `limit` | integer | 1 to `max_list_limit` (default 500) rows |
| `sort` | `priority` (default), `newest`, `oldest`, `project` | Result order. With `before_id` and no `sort`, the order is `newest` |
| `view` | `triage` | Only issues in New, Backlog, or Waitlist |
| `cursor` | text | Next page: the `x-next-cursor` value from the previous response, with the same parameters |

To page, send `sort`; when more results exist, the response has an `x-next-cursor` header. `GET /api/tickets/counts` accepts the same filters. `GET /api/tickets/assignees` (optional `project_id`) lists the members of your visible projects for the assignee filter.

The default limit matches `max_list_limit` from global settings (`500`). Without `sort`, results are ordered by priority rank and descending ticket ID.

## Public Ingest

`POST /ingest` requires `x-app-key`: either a key of the target `project_id`, or the optional instance-wide `APP_INGEST_KEY`.

Project owners manage keys under **Project → Ingest keys**, or through the API:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/projects/{project_id}/ingest-keys` | List keys, including their values |
| `POST` | `/api/projects/{project_id}/ingest-keys` | Create a key; a project can hold two |
| `DELETE` | `/api/projects/{project_id}/ingest-keys/{key_id}` | Revoke a key |

```json
{
  "project_id": 1,
  "kind_id": 1,
  "name": "Ada",
  "email": "ada@example.com",
  "title": "Crash on launch",
  "description": "It occurs after login.",
  "website": ""
}
```

Accepted submissions return `201 Created` with `{"status":"accepted","stored":true}`. Repeated submissions return `201 Created` with `{"status":"duplicate","stored":false}`. Honeypot submissions return `201 Created` with `stored:false`. Rate-limited requests return `429`, and bad app keys return `401`. The default IP limiter permits a burst of 10 and replenishes approximately 10 requests per minute.

## Error Shape

```json
{
  "error": "human-readable message"
}
```

| Status | Meaning |
| --- | --- |
| `400` | Invalid request or invalid metadata |
| `401` | Missing or invalid authentication |
| `403` | Authenticated but forbidden |
| `404` | Resource not found or outside scope |
| `409` | Conflict or protected referenced record |
| `429` | IP or authentication rate limit |
| `500` | Unexpected database or server failure |
| `503` | Backpressure or service unavailable |
