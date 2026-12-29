---
title: Integrations
section: Operations
slug: operations/integrations
order: 3
---

# Integrations

## Public Intake

Send an issue to Sibita with `POST /ingest`:

```bash
curl -X POST https://tickets.example.com/ingest \
  -H "Content-Type: application/json" \
  -H "x-app-key: $APP_INGEST_KEY" \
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
- **Per-project overrides and tests** live inside **`/projects/:id?tab=integrations`** (project owner or superadmin).
- When no DB integration is enabled and `DISCORD_WEBHOOK_URL` is unset, `Notifier::enqueue` short-circuits via an `AtomicBool` (`0` DB queries, `0` queue pressure, `0` drop warnings). The flag refreshes at startup and on every integration write.

| Provider | Configuration | Delivery |
| --- | --- | --- |
| Discord | Webhook URL | Discord-formatted ticket notification |
| Slack | Incoming webhook URL | Slack text message |
| Generic webhook | Endpoint URL | JSON `ticket.created` event |
| Email | SMTP host, port, `tls_mode`, username, password, from address, recipients | SMTP text email |

### SMTP Security Modes (`tls_mode`)

| Mode | Default Port | Behavior |
| --- | :---: | --- |
| `tls` *(default)* | `465` | Implicit TLS (`relay`); verifies server certificate via `webpki-roots` |
| `starttls` | `587` | Required `STARTTLS` upgrade (`starttls_relay`); fails closed if upgrade fails |
| `none` | `1025` | Plaintext SMTP for **local testing only** — rejected for non-local hosts |

Plaintext `tls_mode: "none"` is only allowed when `smtp_host` is `localhost`, `127.0.0.1`, `::1`, `[::1]`, or `host.docker.internal`. Self-signed certificates are rejected in both `tls` and `starttls` modes (bundled Mozilla CAs only; there is no skip-verify flag).

Use a **dedicated, revocable SMTP user** and configure **DKIM + SPF** on your sending domain (merge SPF into your existing `v=spf1` TXT record — never add two) to prevent spoofing and Gmail `via` warnings.

Configuration has three project modes:

| Mode | Behavior |
| --- | --- |
| Inherit | Use the global provider configuration |
| Override | Use provider settings stored for the project |
| Disabled | Do not deliver notifications to this provider |

Superadmins manage global defaults. Project owners manage project overrides. SMTP passwords are stored in the SQLite database (`config_json`), are redacted from API responses (`""`), and are preserved when left blank during an update. Because webhook URLs are not currently filtered by scheme or private-IP range, only grant superadmin or project-owner roles to trusted users.

Test notifications can be sent for each provider inside **Integrations** (global) or a project's **Integrations** tab.

## Issue Export

Issue views can export:

| Format | Contents |
| --- | --- |
| JSON | Ticket metadata and detail collections |
| Markdown | Project, kind, status, priority, reporter, assignee, labels, and description |

For exact endpoints and payloads, use [API reference](../05-reference/01-api.md).
