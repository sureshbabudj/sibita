---
title: Local Development
section: Getting Started
slug: getting-started/local-development
order: 2
---

# Local Development

The local development stack runs Vite for React hot reload and Axum for API requests.

## Frontend

```bash
cd frontend
npm ci
npm run dev
```

Vite serves the UI at `http://localhost:5173`.

## Backend

Create the root `.env` first:

```dotenv
# APP_INGEST_KEY=optional-instance-wide-key
DATABASE_URL=sqlite:tickets.db?mode=rwc
COOKIE_SECURE=false
TRUST_PROXY_HEADERS=false
AUDIT_RETENTION_DAYS=90
DISCORD_WEBHOOK_URL=
```

Then run:

```bash
cd backend
cargo run --bin sibita
```

The backend listens on port `8080` by default.

## Create an Admin

```bash
cd backend
cargo run --bin create_admin
```

## Notification Sandbox (Mailpit + Webhook Tester)

Start the local-only Docker capture stack (bound to `127.0.0.1`):

```bash
npm run dev:mail
```

- **Mailpit UI:** `http://localhost:8025` (plain SMTP on `127.0.0.1:1025`)
  - In **Integrations → Email**, set **SMTP host** `127.0.0.1`, **Security** `None — local only (port 1025)`, leave username/password blank.
- **Webhook Tester UI:** `http://localhost:5175` (use generated URLs for Slack, Discord, or Generic webhook tests).

If Sibita itself runs inside Docker, replace `127.0.0.1` / `localhost` with `host.docker.internal`. Stop with `docker compose -f docker-compose.dev.yml down`.

## Seeded Development Data

```bash
cd backend
cargo run --bin seed
```

The seed creates 1,000 users, 50 projects, memberships, and 5,000 issues. Use only on an isolated development database.

## Quality Commands

| Area | Command |
| --- | --- |
| Rust format | `cd backend && cargo fmt --check` |
| Rust compile | `cd backend && cargo check --all-targets` |
| Rust lints | `cd backend && cargo clippy --all-targets -- -D warnings` |
| Rust tests | `cd backend && cargo test` |
| Frontend format | `cd frontend && npm run format:check` |
| Frontend lint | `cd frontend && npm run lint` |
| Frontend tests | `cd frontend && npm test` |
| Application build | `cd frontend && npm run build` |
| Standalone docs build | `cd frontend && npm run build:docs` |

## Embedded Production Build

```bash
cd frontend
npm ci
npm run build
rm -rf ../backend/frontend_dist
mkdir -p ../backend/frontend_dist
cp -R dist/. ../backend/frontend_dist/
cd ../backend
cargo run --release --bin sibita
```
