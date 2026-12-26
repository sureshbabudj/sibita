# Sibita

Featherweight, self-hosted **issue intake, triage, and project workspace** compiled into a **single `~4.8 MB` Rust binary** (`15 MB` distroless Docker image, `3.75 MB` compressed) with SQLite storage and an embedded React UI + `/docs`.

## Highlights

- **Ultra-low footprint:** `2.1–2.5 MiB` idle RAM, `~34 MiB` peak at 200 concurrent hammering VUs (`64–128 MiB` container ready, `0` OOMs).
- **Single binary, zero runtime ops:** Axum 0.8 + Tokio (`current_thread`) + SQLite (WAL, dual read/write pools) + embedded React 19 / Tailwind v4 SPA and `/docs` (`rust-embed`).
- **Per-project workflows:** Global & project-scoped **Kinds** and weighted **Statuses** that automatically generate Kanban swimlanes (`@dnd-kit/core` drag-and-drop) with duplicate-weight and dependency guards.
- **Rich issues:** Dedicated `title` + optional Markdown `description` (zero-dependency `RichTextEditor` / safe React-element viewer), inline editing, searchable `AssigneeCombobox`, comments, work logs, votes, watchers, history, and JSON/Markdown export.
- **Security & RBAC:** Opaque SHA-256 `HttpOnly` session cookies, Argon2id (`Semaphore::new(1)` backpressure), exact-`Origin` CSRF, CSP/`X-Frame-Options`/`no-referrer`/`nosniff`, per-project roles (`owner` / `editor` / `viewer`), single-use fragment invite links, self-service `/account`, and persistent `audit_events`.
- **Public intake + notifications:** `POST /ingest` (`x-app-key`, honeypot, 5-min dedupe, rate limit) with background Discord webhook forwarding.
- **Embedded documentation:** Served at `/docs` (public, lazy-loaded **`54.2 KB` gzipped** including all 25 Markdown files, GFM tables, `⌘K` search, and zero-dependency SVG Mermaid renderer).

## Measured Docker Performance

Measured in `gcr.io/distroless/static-debian12` (swap disabled, `1,000` users, `50` projects, `5,000` issues, 14-endpoint workload — see [docs/performance.md](docs/performance.md)):

| Container Quota & Load | Idle RAM | Peak RAM | OOMKilled | Throughput | `list_tickets` p50 | `ticket_details` p50 |
| --- | ---: | ---: | :---: | ---: | ---: | ---: |
| `64m` / `0.5 CPU` / `200 VUs` / `60s` | `2.2 MiB` | `33.8 MiB` | `false` | **`385.4 req/s`** | `266.6 ms` | `783.0 ms` |
| `128m` / `1 CPU` / `200 VUs` / `60s` | `2.5 MiB` | `33.9 MiB` | `false` | **`776.7 req/s`** | `95.6 ms` | `264.7 ms` |
| `128m` / `1 CPU` / `400 VUs` / `30s` | `2.4 MiB` | `40.3 MiB` | `false` | **`857.2 req/s`** | `231.7 ms` | `673.7 ms` |
| `80m` / `1 CPU` / `1,000 VUs` / `20s` | `2.5 MiB` | `61.9 MiB` | `false` | **`822.4 req/s`** | `796.9 ms` | `2,349.8 ms` |

## Quick Start — Docker

```bash
docker build -t sibita .

docker run -d --name sibita \
  --memory=128m --memory-swap=128m --cpus=1 \
  -p 127.0.0.1:8080:8080 \
  -v "$(pwd)/data:/data" \
  -e DATABASE_URL=sqlite:/data/tickets.db?mode=rwc \
  -e APP_INGEST_KEY="$(openssl rand -hex 24)" \
  -e ALLOWED_ORIGINS=https://sibita.example.com \
  -e COOKIE_SECURE=true \
  -e BOOTSTRAP_ADMIN_EMAIL=admin@example.com \
  -e BOOTSTRAP_ADMIN_USERNAME=admin \
  -e BOOTSTRAP_ADMIN_PASSWORD=change-me-at-least-8-chars \
  sibita
```

> Remove `BOOTSTRAP_ADMIN_PASSWORD` after your first login. It only runs when the `users` table is empty.

## Deploy on Coolify

1. **New Resource → Application → Git Repository** (`master` branch, Build Pack: `Dockerfile`).
2. **Ports Exposes:** `8080` · **Health Check:** `/health` on port `8080`.
3. **Persistent Storage:** mount a volume at **`/data`**.
4. **Environment Variables:** set `DATABASE_URL=sqlite:/data/tickets.db?mode=rwc`, `APP_INGEST_KEY`, `ALLOWED_ORIGINS=https://your-domain`, `COOKIE_SECURE=true`, `TRUST_PROXY_HEADERS=true`, and the one-time `BOOTSTRAP_ADMIN_*` variables (remove password after signing in).
5. **Resource Limits:** `128m` RAM (or `80m`), `0.5`–`1` CPU.

## Local Development

```bash
cp .env.example .env
cd frontend && npm ci && cd ..

# Create initial superadmin (interactive CLI)
cd backend && cargo run --bin create_admin && cd ..

# Optional: seed 1,000 users, 50 projects, 1,931 memberships, 5,000 issues
# (local testing only; shared seed password: SeedPass123!)
npm run seed

# Run API (:8080) + Vite HMR (:5173)
npm run dev
```

Open `http://localhost:5173` for the workspace or `http://localhost:5173/docs` for the embedded documentation.

## Public Intake Example (`POST /ingest`)

```bash
curl -X POST https://sibita.example.com/ingest \
  -H "Content-Type: application/json" \
  -H "x-app-key: $APP_INGEST_KEY" \
  -d '{
    "project_id": 1,
    "kind_id": 1,
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "title": "Crash on launch",
    "description": "Occurs right after login.",
    "website": ""
  }'
```

*(Keep `website` empty — it acts as a honeypot field.)*

## Environment Variables

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `APP_INGEST_KEY` | Yes | — | Shared key for `POST /ingest` (`x-app-key`) |
| `DATABASE_URL` | No | `sqlite:tickets.db?mode=rwc` | SQLite path/URI |
| `PORT` | No | `8080` | HTTP listen port |
| `COOKIE_SECURE` | No | `true` | Set `false` only for local HTTP testing |
| `ALLOWED_ORIGINS` | No | *(same Host)* | Comma-separated exact origins for mutations |
| `TRUST_PROXY_HEADERS` | No | `false` | Enable only behind a trusted reverse proxy |
| `READ_DB_MAX_CONNECTIONS` | No | `2` (1 core) / `4` (multi-core) | Read-only SQLite pool size (`1..=8`) |
| `DISCORD_WEBHOOK_URL` | No | *(disabled)* | Optional `https://` Discord webhook (`""` for benchmarks) |
| `TICKET_RETENTION_DAYS` | No | *(off)* | Optional ticket auto-purge age in days (`0` disables) |
| `AUDIT_RETENTION_DAYS` | No | `90` | Audit log auto-purge age in days (`0` disables) |
| `BOOTSTRAP_ADMIN_EMAIL` / `_USERNAME` / `_PASSWORD` | No | — | Optional one-time initial superadmin (all 3 required together) |
| `RUST_LOG` | No | `info` | `tracing` log filter |

## Tests & Benchmarking

```bash
# Backend tests & lint
cd backend && cargo test && cargo clippy --all-targets -- -D warnings

# Frontend typecheck, build, tests, lint
cd frontend && npx tsc --noEmit && npm run build && npm test && npm run lint

# Docker cgroup load test (200 VUs, 60s, 128m RAM, 1 CPU)
./scripts/bench-docker.sh
```

## Documentation

Full guides are in [`docs/`](docs/) and embedded live at **`/docs`**:

- **Overview:** [Introduction](docs/01-overview/01-introduction.md) · [Core Concepts](docs/01-overview/02-core-concepts.md)
- **Getting Started:** [Setup & Installation](docs/02-getting-started/01-setup-and-installation.md) · [How to Use](docs/02-getting-started/02-how-to-use.md)
- **Architecture:** [Backend](docs/03-architecture/01-backend-architecture.md) · [Frontend](docs/03-architecture/02-frontend-architecture.md) · [UI / UX Flow](docs/03-architecture/03-ui-ux-flow.md)
- **Operations:** [Security & Audit](docs/04-operations/01-security-and-audit.md) · [Integrations](docs/04-operations/02-integrations.md) · [Scaling & Concurrency](docs/04-operations/03-scaling-and-concurrency.md)
- **Benchmarks:** [Performance Findings](docs/performance.md)

## License

Intended as open source; add a `LICENSE` file (e.g. MIT or Apache-2.0) before public redistribution.
