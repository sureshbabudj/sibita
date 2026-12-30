# <img src="docs/assets/logo.svg" alt="" width="32" height="32"> Sibita

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

**Sibita** — **Si**ngle + **Bi**nary + **T**icket + **A**dmin

Sibita is a self-hosted issue intake, triage, and project workspace for small teams and product builders. It combines a React interface, an Axum API, SQLite, authentication, project permissions, Discord notifications, and documentation in a lightweight deployment.

**[Read the documentation](https://sureshbabudj.github.io/sibita/)**

| | |
| --- | --- |
| Source code | https://github.com/sureshbabudj/sibita |
| Documentation | https://sureshbabudj.github.io/sibita/ |
| Container image | `ghcr.io/sureshbabudj/sibita` |
| Runtime | Rust + Axum + SQLite |
| Interface | React + TypeScript + Vite |
| Platform | Linux AMD64 and ARM64 |
| Image size | about `15.1 MB` unpacked / `3.76 MB` compressed |
| Load tested at `80 MiB` / `1 CPU` | About `800 req/s`; `1,000` concurrent users (`30s`, `64 MiB` peak) |

## Why Sibita

- Accept public waitlist, bug, feedback, and support submissions.
- Per-project ingest keys that owners can reveal, copy, rotate, and revoke.
- Organize work with projects, kinds, weighted statuses, and a Kanban board per project.
- Search and filter by kind, status, priority, and assignee, on the board or across all projects.
- Manage issues with titles, Markdown descriptions, assignees, labels, comments, work logs, attachments, votes, and watchers.
- Configure global runtime limits, TTLs, and timeouts live from `/settings` (superadmin), shared SMTP in `/integrations`, and per-project email status/delete/comment/`@mention` rules + branded HTML templates in `/projects/:id?tab=integrations` (plus Discord, Slack, and generic webhooks).
- Local notification sandbox via `npm run dev:mail` (Mailpit SMTP `:1025` / UI `:8025` + `webhook-tester` `:5175`).
- Separate project access with owner, editor, and viewer roles.
- Protect accounts with Argon2id passwords, opaque HttpOnly sessions, exact-Origin checks, and audit events.
- Run with one SQLite file and no Redis, external queue, or separate frontend server.

```mermaid
flowchart LR
    Public["Landing pages / apps"] -->|POST /ingest| Sibita
    Team["Team browser"] -->|HTTP + cookie| Sibita
    Sibita["Sibita binary"] --> React["Embedded React SPA"]
    Sibita --> API["Axum API"]
    API --> SQLite[("SQLite")]
    API --> Discord["Discord webhook"]
```

![Sibita Kanban board with swimlanes for Backlog, New, Triage, In Progress, Review, and Done](./docs/assets/kanban.png)

## Quick Start with Docker

Pull and run the published multi-architecture image:

```bash
mkdir -p data

docker run -d \
  --name sibita \
  --restart unless-stopped \
  --memory=128m \
  --memory-swap=128m \
  --cpus=1 \
  -p 127.0.0.1:8080:8080 \
  -v "$(pwd)/data:/data" \
  -e DATABASE_URL=sqlite:/data/tickets.db?mode=rwc \
  -e COOKIE_SECURE=true \
  -e ALLOWED_ORIGINS=https://sibita.example.com \
  -e TRUST_PROXY_HEADERS=false \
  ghcr.io/sureshbabudj/sibita:latest
```

`--memory=128m` leaves comfortable headroom for attachments and traffic bursts; the image is load tested at `80 MiB` / `1 CPU` (`./deploy.sh` uses `80m` with `0.5` CPU). See [Performance](docs/05-reference/04-performance.md).

Or use the included `docker-compose.yml` with the same limits and volume:

```bash
cp .env.example .env   # set ALLOWED_ORIGINS and first-boot admin values
docker compose up -d
```

Open `https://sibita.example.com` behind an HTTPS reverse proxy.

Create the initial superadmin on the first container start by setting all three bootstrap variables:

```dotenv
BOOTSTRAP_ADMIN_EMAIL=admin@example.com
BOOTSTRAP_ADMIN_USERNAME=admin
BOOTSTRAP_ADMIN_PASSWORD=replace-with-a-strong-password
```

Bootstrap runs only when the `users` table is empty. Remove all three `BOOTSTRAP_ADMIN_*` variables together after the account is created (removing only the password causes startup to fail). The published distroless image does not include a shell or bootstrap CLI. With Compose, delete those lines from `.env` and run `docker compose up -d --force-recreate`.

## Deploy with Coolify

1. Create an application from this repository or the `ghcr.io/sureshbabudj/sibita:latest` image.
2. Expose port `8080`.
3. Mount a persistent volume at `/data`.
4. Set `DATABASE_URL=sqlite:/data/tickets.db?mode=rwc`.
5. After first sign-in, generate an ingest key under **Project → Ingest keys**. `APP_INGEST_KEY` is an optional instance-wide key.
6. Set `COOKIE_SECURE=true`.
7. Set `ALLOWED_ORIGINS` to the exact public HTTPS origin.
8. Configure the reverse proxy health check as `GET /health`.
9. Keep `TRUST_PROXY_HEADERS=false` unless the proxy overwrites forwarded IP headers.

Example environment:

```dotenv
DATABASE_URL=sqlite:/data/tickets.db?mode=rwc
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://sibita.example.com
TRUST_PROXY_HEADERS=false
AUDIT_RETENTION_DAYS=90
DISCORD_WEBHOOK_URL=
```

Never mount SQLite over network storage shared by multiple Sibita instances.

## Public Issue Intake

Each project has its own ingest key, managed by project owners under **Project → Ingest keys** (reveal, copy, rotate, revoke). Send it as `x-app-key`, with the matching `project_id`.

```bash
curl -X POST https://sibita.example.com/ingest \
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

The `website` field is a honeypot. Public submissions receive the project default status and normal priority.

## Local Development

```bash
cp .env.example .env
npm ci

# Terminal 1
npm run dev

# Terminal 2
cd backend
cargo run --bin create_admin -- \
  admin@example.com \
  admin \
  replace-with-a-strong-password
```

The frontend is served by Vite at `http://localhost:5173`. The Rust API listens on port `8080` by default.

Quality and build commands:

```bash
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run build:docs

cd backend
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Build artifacts:

| Artifact | Output |
| --- | --- |
| Application | `frontend/build/` |
| Standalone documentation | `frontend/docs-build/` (pre-rendered `index.html` per docs route; base defaults to `/sibita/`, override with `VITE_DOCS_BASE`) |
| Docker application assets | Embedded in the Rust binary |

## Documentation

The hosted documentation is at https://sureshbabudj.github.io/sibita/.

| Topic | Guide |
| --- | --- |
| Introduction | [Overview](docs/01-overview/01-introduction.md) |
| Core concepts | [Projects, kinds, statuses, roles](docs/01-overview/02-core-concepts.md) |
| Installation | [Docker and native setup](docs/02-getting-started/01-setup-and-installation.md) |
| Local development | [Frontend and backend workflow](docs/02-getting-started/02-local-development.md) |
| First run | [Initial project checklist](docs/02-getting-started/03-first-run.md) |
| Architecture | [System, backend, frontend, and data model](docs/03-architecture/) |
| Operations | [Configuration, deployment, security, scaling, backups](docs/04-operations/) |
| API reference | [HTTP routes and payloads](docs/05-reference/01-api.md) |
| Database | [Schema and migration reference](docs/05-reference/02-database.md) |
| CLI and scripts | [Developer commands](docs/05-reference/03-cli-and-scripts.md) |
| Performance | [Capacity and benchmark evidence](docs/05-reference/04-performance.md) |

## Deployment Outputs

| Output | Destination |
| --- | --- |
| Docker image | GitHub Container Registry |
| Multi-architecture image | AMD64 and ARM64 |
| Documentation | GitHub Pages at `gh-pages` |
| Embedded application | Served by Sibita itself |

Pushes to `master` trigger the Docker workflow and publish the standalone documentation to GitHub Pages.

## Backups

Back up SQLite from the host against the bind-mounted data directory:

```bash
mkdir -p backups
sqlite3 ./data/tickets.db \
  ".backup './backups/tickets-$(date +%F-%H%M%S).db'"
```

The published distroless image has no shell or `sqlite3` binary, so run backups on the host rather than with `docker exec sibita ...`. Keep environment configuration and secrets in your secret manager or deployment system. The React and Rust artifacts are reproducible; the SQLite database is application state.

## Repository Layout

```text
backend/     Axum API, SQLx migrations, authentication, and Discord worker
frontend/    React application and standalone documentation entry
docs/        Markdown documentation source
scripts/     Deployment and benchmark scripts
.github/     Container and GitHub Pages workflows
```

## Contributing and Security

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, checks, and pull request guidelines. Report vulnerabilities privately according to [SECURITY.md](SECURITY.md) — please do not open a public issue for security problems.

## Credits

Thank you to the maintainers and contributors of the open source projects Sibita is built on, including [Rust](https://www.rust-lang.org/), [Axum](https://github.com/tokio-rs/axum), [Tokio](https://tokio.rs/), [SQLite](https://sqlite.org/), [SQLx](https://github.com/launchbadge/sqlx), [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/), and [Pele](https://pele.run/). See the [full list of credits](docs/06-community/01-credits.md).

## License

Sibita is licensed under the [Apache License 2.0](LICENSE).
