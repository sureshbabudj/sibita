# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences (confirmed):

- **Primary operator:** the owner of a portfolio of small consumer apps (e.g. FitTrack), who runs Sibita day-to-day to triage inbound waitlist signups, bug reports, and feedback for all their apps from one place.
- **Clients and collaborators:** invited into individual projects, so they see only their own tickets and signups. Roles are viewer, editor, and owner; a superadmin manages users across the instance.

## Product Purpose

Sibita is a self-hosted issue intake, triage, and project workspace. Landing pages and apps POST waitlist signups, bugs, and feedback to `/ingest`; every submission is stored in SQLite, announced through the configured integrations in the background, and triaged in the workspace. Success means no signup or support ticket from any app ever goes unseen.

## Positioning

One featherweight, self-contained binary that does intake + triage for a portfolio of small apps: per-project ingest keys, honeypot field, duplicate suppression, rate limiting, and notifications, in a distroless image of about `15.1 MB` (`3.76 MB` compressed), load tested at `80 MiB` / `1 CPU`. A SaaS triage tool could copy the features but not the single-binary, run-anywhere footprint.

## Operating Context

- Landing pages POST JSON to `/ingest` with the target `project_id`, sending that project's key as `x-app-key`.
- Project owners reveal, copy, rotate, and revoke keys under **Project → Ingest keys**. `APP_INGEST_KEY` is an optional instance-wide key.
- The operator signs in with email and password, works one project at a time on the Kanban board, and uses **All Issues** to search and filter across projects.
- New submissions and changes can be sent to Discord, Slack, a webhook, or email, with instance defaults and per-project overrides.
- Deployed as a single Docker container on a small host with a SQLite volume at `/data`.

## Capabilities and Constraints

- **Workspace:** projects, global and project-local kinds and statuses, weighted swimlanes, priorities (low, normal, high), assignees, labels, comments, work logs, URL attachments, votes, watchers, and history.
- **Access:** server-side sessions, Argon2id passwords, invitations, password reset, project roles, and an audit trail.
- **Intake protections:** honeypot `website` field, duplicate suppression (5 minutes by default), per-IP rate limiting, and an 8 KB request limit.
- **Search and filters:** the board and All Issues search on the server with plain SQL `LIKE` (no search index) and filter by kind, status, priority, and assignee.
- **Settings:** rate limits, duplicate window, session and invite lifetimes, and list size are adjustable at runtime.
- **HTTP API:** documented in `docs/05-reference/01-api.md`.
- Frontend and documentation are embedded into the Rust binary at build time (`axum-embed`).
- Constraints: tiny runtime footprint is a hard product constraint; no external JS/CDN at runtime (the binary serves all assets); one instance owns the SQLite database.

**Budgets (every new feature must respect them), based on measurements from 30 December 2026:**

- Compressed image of 3.8 MB at most (measured about 3.76 MB with `docker save | gzip -9`).
- At 80 MiB and 1 CPU: 1,000 concurrent load-test users complete every run at about 800 req/s. These are concurrent users, not requests per second.
- At 128 MiB and 1 CPU (the `docker-compose.yml` limit): 1,425 users complete every run. At 80 MiB, only half did.
- Measure image size, throughput, and peak memory before and after with `scripts/loadtest.mjs`.

**Known limits:**

- Project ingest keys are stored in plain text so owners can reveal them.
- An ingest key embedded in a public web page is visible to its visitors; rate limits, the honeypot, and rotation limit the damage.

## Brand Commitments

- "Sibita" is the final product name (confirmed). App names it serves (e.g. FitTrack) are real.
- The logo is the ticket mark in `docs/assets/logo.svg`.

## Evidence on Hand

- Working full-stack implementation: `backend/src/` (Axum + SQLx + SQLite), `frontend/src/` (React 19 + Vite 6), `Dockerfile`, `deploy.sh`, `.env.example`.
- Public documentation at https://sureshbabudj.github.io/sibita/ and measured benchmarks in `docs/05-reference/04-performance.md`.
- No marketing copy, customers, or testimonials exist; future work must not fabricate claims.

## Product Principles

1. **Nothing slips.** Every submission from every app lands, is seen, and gets sorted. Dedupe and rate limits protect the intake, not hide it.
2. **Featherweight by default.** Single self-contained binary, tiny container, zero external dependencies at runtime; every frontend byte must earn its place.
3. **Low-friction intake.** Any landing page, any app: one POST with its project key.
4. **Operator clarity first.** The workspace optimizes for scanning and fast triage decisions, not for decoration.

## Accessibility & Inclusion

No product-specific standard was established yet; the workspace should meet standard WCAG AA contrast and keyboard operation (inferred, labeled).
