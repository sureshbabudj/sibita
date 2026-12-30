---
title: Configuration
section: Operations
slug: operations/configuration
order: 2
---

# Configuration

Sibita reads environment variables at startup. Invalid required values prevent startup.

## Environment Table

| Variable | Required | Default | Behavior |
| --- | :---: | --- | --- |
| `APP_INGEST_KEY` | No | None | Instance-wide `x-app-key` accepted for every project; prefer per-project keys |
| `DATABASE_URL` | No | `sqlite:tickets.db?mode=rwc` | SQLite writer URL |
| `PORT` | No | `8080` | HTTP listen port |
| `COOKIE_SECURE` | No | `true` | Send the session cookie with the `Secure` attribute |
| `ALLOWED_ORIGINS` | No | Same-host check | Comma-separated exact allowed browser origins |
| `TRUST_PROXY_HEADERS` | No | `false` | Trust forwarding IP headers |
| `INGEST_RATE_LIMIT_PERIOD_SECONDS` | No | `6` | Startup fallback seconds for each ingest token to replenish (10 req/min); overridden once saved in `/settings` (`app_settings`). Invalid or `0` values fall back to `6` |
| `INGEST_RATE_LIMIT_BURST_SIZE` | No | `10` | Startup fallback max burst of public ingest requests per IP; overridden once saved in `/settings` (`app_settings`). Invalid or `0` values fall back to `10` |
| `READ_DB_MAX_CONNECTIONS` | No | 2 or 4 | Reader pool size (`2` on 1 core, `4` on 2+ cores), clamped to `1..=8` |
| `DISCORD_WEBHOOK_URL` | No | Disabled | Valid HTTPS Discord webhook URL |
| `TICKET_RETENTION_DAYS` | No | Disabled | Prune tickets older than this number of days (`0` disables) |
| `AUDIT_RETENTION_DAYS` | No | `90` | Prune audit rows older than this number of days (`0` disables) |
| `RUST_LOG` | No | `info` | Tracing filter |
| `BOOTSTRAP_ADMIN_EMAIL` | No | None | One-time initial superadmin email (runs only when `users` is empty; set or remove all three `BOOTSTRAP_ADMIN_*` vars together) |
| `BOOTSTRAP_ADMIN_USERNAME` | No | None | One-time initial superadmin username (same group as above) |
| `BOOTSTRAP_ADMIN_PASSWORD` | No | None | One-time initial superadmin password (same group as above) |
| `VITE_DOCS_URL` | No | `/docs` | Frontend **build-time** docs link URL (ignored at runtime on prebuilt images) |

Boolean values accept exact `1`, `true`, `TRUE`, `yes` and `0`, `false`, `FALSE`, `no`. Unrecognized values use the documented default.

## Live Runtime Settings (`/settings`)

Superadmins can tune operational knobs at runtime without restarting via **Settings** (`/settings`, backed by `app_settings`):

| Setting | Default | Valid Range |
| --- | ---: | --- |
| `ingest_rate_period_seconds` | `6` *(env fallback)* | `1..=3600` |
| `ingest_rate_burst_size` | `10` *(env fallback)* | `1..=1000` |
| `ingest_dedupe_minutes` | `5` | `0..=1440` (`0` disables) |
| `session_ttl_days` | `7` | `1..=90` |
| `invite_ttl_days` | `7` | `1..=90` |
| `login_rate_max_per_min` | `10` | `1..=1000` |
| `max_list_limit` | `500` | `10..=5000` |
| `webhook_timeout_secs` | `10` | `1..=60` |

Saving a changed rate or burst value swaps the affected `governor` limiter under `RwLock` and resets its active per-key buckets (accepted trade-off for rare admin updates). Infrastructure settings (`DATABASE_URL`, `PORT`, `ALLOWED_ORIGINS`, `APP_INGEST_KEY`, `READ_DB_MAX_CONNECTIONS`, SQLite `cache_size`) stay env-only.

## Database URL

Use an absolute database path with Docker:

```dotenv
DATABASE_URL=sqlite:/data/tickets.db?mode=rwc
```

For native local development:

```dotenv
DATABASE_URL=sqlite:tickets.db?mode=rwc
```

Mount the directory containing the database, not only the database file.

## Origin Policy

Set exact origins in production:

```dotenv
ALLOWED_ORIGINS=https://tickets.example.com
COOKIE_SECURE=true
```

Do not include a path or trailing slash. Multiple origins are comma-separated.

## Proxy Policy

Keep proxy trust disabled unless the process is reachable only through a trusted reverse proxy that overwrites forwarding headers.

```dotenv
TRUST_PROXY_HEADERS=true
```

## Discord

```dotenv
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...
```

Use an empty value to disable delivery:

```dotenv
DISCORD_WEBHOOK_URL=
```

## Retention

Set `0` or omit the variable to disable:

```dotenv
TICKET_RETENTION_DAYS=0
AUDIT_RETENTION_DAYS=90
```

Retention runs every five minutes. It prunes expired sessions and optionally old tickets and audit events.
