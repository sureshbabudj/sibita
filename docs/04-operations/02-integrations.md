---
title: Integrations
section: Operations
slug: operations/integrations
order: 3
---

# Integrations

## Public Intake

Send an issue to Sibita with `POST /ingest`, using the key from the project's **Ingest keys** tab:

```bash
curl -X POST https://tickets.example.com/ingest \
  -H "Content-Type: application/json" \
  -H "x-app-key: $SIBITA_INGEST_KEY" \
  -d '{
    "project_id": 1,
    "kind_id": 1,
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "title": "Crash on launch",
    "description": "The issue occurs after login.",
    "website": ""
  }'
```

| Field | Required | Notes |
| --- | :---: | --- |
| `project_id` | Yes | Existing project |
| `kind_id` | Yes | Kind enabled for the project |
| `title` | No | Defaults from description or reporter name |
| `description` | No | Also accepts `message` as a compatibility alias |
| `name` | No | Maximum 100 characters |
| `email` | No | Maximum 150 characters |
| `website` | No | Honeypot; non-empty values are silently dropped |

Public submissions always receive `normal` priority and the project's default status.

The request is deduplicated by project, email, title, and description within five minutes. Duplicate submissions return `201 Created` with `{"status":"duplicate","stored":false}`. They also pass IP rate limiting and a hidden honeypot check. The default limiter allows a burst of 10 requests and replenishes 1 token every 6 seconds.

## Discord

Set `DISCORD_WEBHOOK_URL` to a valid HTTPS webhook.

- New issues enqueue on a bounded channel with capacity 100.
- A worker sends a formatted Markdown notification.
- `@everyone` and `@here` are disabled.
- Messages are truncated safely at UTF-8 boundaries.
- Queued messages drain during graceful shutdown.

If Discord is slow or unavailable, HTTP intake and issue creation should remain responsive due to bounded asynchronous delivery.

Set `DISCORD_WEBHOOK_URL=` during load tests to prevent external traffic.

## Notification Integrations

- **`/integrations`** is always **global scope** (superadmin only) for workspace defaults.
- **Per-project settings and tests** live inside **`/projects/:id?tab=integrations`** (project owner or superadmin).
- When no project has `enabled = 1` in `project_integrations` and `DISCORD_WEBHOOK_URL` is unset, `Notifier::enqueue` short-circuits via an `AtomicBool` (`0` DB queries, `0` queue pressure, `0` drop warnings). The flag refreshes at startup and on every integration write.

| Provider | Global Setting | Delivery |
| --- | --- | --- |
| Discord | Webhook URL | Discord-formatted ticket notification |
| Slack | Incoming webhook URL | Slack text message |
| Generic webhook | Endpoint URL | JSON event (`ticket.created`, `ticket.status_changed`, `ticket.deleted`, `ticket.test`) |
| Email | SMTP connection | Branded HTML + plain-text email |

### Unified Global vs. Project Model (All Providers)

- **Global (`/integrations`):** Connection settings **only** (`webhook_url` or SMTP) — no manual global enable toggle and no status rules. Presence of a non-empty `webhook_url` / `smtp_host` marks a provider **configured** (available for inheritance). Clearing it turns off global inheritance while leaving project overrides working.
- **Project (`/projects/:id?tab=integrations`):**
  - **Notifications enabled (`On` / `Off`):** Independent master switch for the project (defaults to **Off**; applies in both **Inherit** and **Override** modes). Legacy `mode: "disabled"` rows are normalized to `inherit` + `Off`.
  - **Connection source:** **`Inherit from global`** (uses global URL/SMTP) or **`Use project override`** (uses project-specific URL/SMTP).
  - **Rules & Branding:** Always configured per project, independent of connection source.

### Webhook Rules (Discord, Slack, Generic Webhook)

All three shared-channel providers match `Created`, `StatusChanged`, and `Deleted` against **`notify_status_keys`** (a single autocomplete badge list including **`Deleted (on delete)`**). Leaving it empty turns off all channel posts. `Assigned` and `Commented` events are not sent to shared webhook channels; **`Send test`** always runs.

Generic webhook payloads include `event` (`ticket.created`, `ticket.status_changed`, `ticket.deleted`, `ticket.test`), `project`, and `ticket` (including `status_key` and `old_status`).

### Email Routing Rules

No email is sent implicitly to owners — recipients must be explicitly configured (except direct assignment and comment notifications):

| Trigger | Key | Recipients |
| --- | --- | --- |
| Created / Status changed | `status_rules` (`[{ status_key, recipient_user_ids }]`) | Active project members matched by the issue's status key (covers both initial status on create and transitions) |
| Deleted *(owner/superadmin only)* | `status_rules` with `status_key: "deleted"` | Active project members selected on the **Deleted (on delete)** rule |
| Assigned | `notify_on_assign` *(default `true`)* | Newly assigned active user only |
| Comment added | `notify_on_comment` *(default `true`)* | Issue assignee (skipped when the assignee authored the comment) |
| `@username` mention | `notify_on_mention` *(default `true`)* | Tagged active project members (skipped for self-mentions; deduplicated with assignee) |
| Test | `Send test` | First non-empty set from `status_rules` (or legacy `recipients`) |

Comment mentions ignore inline/fenced code and email addresses (`foo@bar.com`), trim trailing dots, enforce 1–32 ASCII username chars, and cap at **20** unique mentions per comment. Only `POST /api/tickets/{id}/comments` notifies; comment edits remain silent.

### Email Template & Branding

Emails are sent as `multipart/alternative` (plain text + table-safe HTML) with all dynamic text HTML-escaped:

| Field | Default | Validation / Notes |
| --- | --- | --- |
| `brand_name` | Project name | Shown in header and default footer |
| `brand_color` | `#3525CD` | Strictly `#RRGGBB` hex |
| `logo_url` | None | Optional `http://` or `https://` URL |
| `intro_text` | Empty | Optional paragraph rendered above the issue card |
| `footer_text` | `Sent by {brand_name}` | Plain text rendered in footer |

### Transactional Emails (Invitations & Password Resets)

Transactional emails are sent regardless of the project's **`Notifications enabled`** (`On` / `Off`) switch:

| Email | SMTP Source | Fallback when unconfigured or failed |
| --- | --- | --- |
| Project invitation | Project override SMTP if configured, else global SMTP merged with project branding | Returns `email_sent: false` and `invite_token` so the UI shows the copyable invite link |
| Password reset | Global SMTP only (no project scope) | `POST /api/auth/forgot-password` returns `503` (checked before user lookup) |

When an invitation email succeeds (`email_sent: true`), `invite_token` is omitted from the API response. Password reset links expire after **60 minutes**, are single-use, and are delivered to `/reset-password#<token>`. Configure `ALLOWED_ORIGINS` behind reverse proxies so emailed links don't fall back to the `Host` header.

### SMTP Security Modes (`tls_mode`)

| Mode | Default Port | Behavior |
| --- | :---: | --- |
| `tls` *(default)* | `465` | Implicit TLS (`relay`); verifies server certificate via `webpki-roots` |
| `starttls` | `587` | Required `STARTTLS` upgrade (`starttls_relay`); fails closed if upgrade fails |
| `none` | `1025` | Plaintext SMTP for **local testing only** — rejected for non-local hosts |

Plaintext `tls_mode: "none"` is only allowed when `smtp_host` is `localhost`, `127.0.0.1`, `::1`, `[::1]`, or `host.docker.internal`. Self-signed certificates are rejected in both `tls` and `starttls` modes (bundled Mozilla CAs only; there is no skip-verify flag).

Use a **dedicated, revocable SMTP user** and configure **DKIM + SPF** on your sending domain (merge SPF into your existing `v=spf1` TXT record — never add two) to prevent spoofing and Gmail `via` warnings.

Superadmins manage global defaults and any project. Project owners manage project overrides, notification rules, and branding. SMTP passwords are stored in the SQLite database (`config_json`), are redacted from API responses (`""`), and are preserved when left blank during an update. Because webhook URLs are not currently filtered by scheme or private-IP range, only grant superadmin or project-owner roles to trusted users.

Test notifications can be sent for every provider inside a project's **Integrations** tab in both **Inherit** and **Override** modes.

## Issue Export

Issue views can export:

| Format | Contents |
| --- | --- |
| JSON | Ticket metadata and detail collections |
| Markdown | Project, kind, status, priority, reporter, assignee, labels, and description |

For exact endpoints and payloads, use [API reference](../05-reference/01-api.md).
