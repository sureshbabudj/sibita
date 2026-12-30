---
title: Installation
section: Getting Started
slug: getting-started/installation
order: 1
---

# Installation

Sibita can run from Docker or directly as a Rust binary. Docker is the recommended production path because it includes the frontend and backend in one image.

## Prerequisites

| Method | Requirements |
| --- | --- |
| Docker | Docker Engine or Docker Desktop |
| Native | Rust stable, Node.js 20+, npm |
| Reverse proxy | HTTPS endpoint for production cookie authentication |

## Docker Quick Start

1. Copy the environment template:

```bash
cp .env.example .env
```

2. Set at least `APP_INGEST_KEY` and configure `DATABASE_URL` for the persistent volume:

```dotenv
APP_INGEST_KEY=replace-with-a-long-random-secret
DATABASE_URL=sqlite:/data/tickets.db?mode=rwc
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://tickets.example.com
TRUST_PROXY_HEADERS=false
AUDIT_RETENTION_DAYS=90
DISCORD_WEBHOOK_URL=
```

3. Build and run:

```bash
mkdir -p data
docker build -t sibita .
docker run -d \
  --name sibita \
  --restart unless-stopped \
  --memory=128m \
  --memory-swap=128m \
  --cpus=1 \
  -p 127.0.0.1:8080:8080 \
  --env-file .env \
  -v "$(pwd)/data:/data" \
  sibita
```

`--memory=128m` leaves comfortable headroom; the image is verified down to `80 MiB` / `1 CPU` (the limit used by `./deploy.sh`).

4. Verify:

```bash
curl -i http://127.0.0.1:8080/health
```

The deploy script provides the same flow with an 80 MiB memory limit:

```bash
./deploy.sh
```

### Docker Compose

For the published image, the repository includes `docker-compose.yml` with the same limits and data volume:

```bash
cp .env.example .env
# Set APP_INGEST_KEY, ALLOWED_ORIGINS, and the BOOTSTRAP_ADMIN_* values on first boot.
docker compose up -d
```

After the initial account exists, remove all three `BOOTSTRAP_ADMIN_*` lines from `.env` and run `docker compose up -d --force-recreate`.

## Native Binary

```bash
cd frontend
npm ci
npm run build
cd ../backend
mkdir -p frontend_dist
cargo run --release --bin sibita
```

The production binary expects `frontend/build` to be copied or mounted in `backend/frontend_dist` before the Rust build. The Docker build performs this automatically.

## Create the First Superadmin

After the database is initialized, run the account bootstrap helper:

```bash
cd backend
cargo run --bin create_admin
```

Follow the prompts. The CLI creates or verifies the initial administrator account.

## First Request

Open `http://127.0.0.1:8080` behind a reverse proxy or directly in local development. `/docs` is available without authentication.

Next:

- [Local development](./02-local-development.md)
- [First-run workflow](./03-first-run.md)
- [Environment configuration](../04-operations/01-configuration.md)
