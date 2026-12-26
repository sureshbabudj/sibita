# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences (confirmed):

- **Primary operator:** the owner of a portfolio of small consumer apps (e.g. FitTrack), who runs the Sibita board day-to-day to triage inbound waitlist signups, bug reports, and feedback for all their apps from one place.
- **Clients:** the board is client-facing — the owner shows or hands the board to clients so they can view their own tickets and signups. (Per-client scoping does not exist yet; see Open Decisions.)

## Product Purpose

Sibita is a self-hosted intake and triage board. Landing pages of the owner's apps POST waitlist signups, bugs, and feedback to a single `/ingest` endpoint; every submission is stored in SQLite, forwarded to Discord in the background, and triaged in a single admin board (filter by app/status, change status/priority, edit, delete). Success means no signup or support ticket from any app ever goes unseen.

## Positioning

One featherweight, self-contained binary that does intake + triage for a portfolio of small apps: app-agnostic ingest key, honeypot field, 5-minute duplicate suppression, per-route rate limiting, Discord forwarding — a whole leads-and-support pipeline in a sub-15 MB distroless container running at 80 MB RAM. A SaaS triage tool could copy the features but not the single-binary, run-anywhere footprint.

## Operating Context

- Landing pages embed a small form POST (JSON) to `/ingest` with the public `APP_INGEST_KEY`.
- The operator opens the admin board in a browser, enters the `ADMIN_SECRET`, and triages: scan by app/status, set status (new → in_progress → done) and priority (low/normal/high), edit fields, or delete.
- New submissions arrive as Discord notifications.
- Deployed as a single Docker container on a small host (80 MB RAM, 0.5 CPU, SQLite volume at `/data`).

## Capabilities and Constraints

- Endpoints (as built): `POST /ingest` (x-app-key), `GET /api/tickets?app=&status=` (x-admin-secret, LIMIT 500), `PATCH /api/tickets/:id`, `DELETE /api/tickets/:id`.
- Ticket fields: id, app, kind (waitlist_ios | waitlist_android | bug | feedback), name, email, message, status (new | in_progress | done), priority (low | normal | high), created_at (UTC).
- Intake protections: empty honeypot `website` field required, 5-minute duplicate suppression (429), per-route rate limiting.
- Frontend is embedded into the Rust binary at build time (`axum-embed`); the same Vite proxy is used in dev.
- Constraints: tiny runtime footprint is a hard product constraint; no external JS/CDN at runtime (self-contained binary serves all assets).

**Open decisions (recorded, not settled):**

- Auth redesign is planned by the owner — the current `ADMIN_SECRET` header + `localStorage` flow is interim and intentionally left as-is for now.
- Per-client scoping/views: desired (board is client-facing) but not designed yet.

## Brand Commitments

- "Sibita" is the final product name (confirmed). App names it serves (e.g. FitTrack) are real.

## Evidence on Hand

- Working full-stack implementation: `backend/src/` (axum + sqlx + SQLite), `frontend/src/` (React 19 + Vite 6), `Dockerfile`, `deploy.sh`, `.env.example`.
- No logo, marketing copy, or imagery exists yet — future work must not fabricate claims (customers, testimonials, benchmarks).

## Product Principles

1. **Nothing slips.** Every submission from every app lands, is seen, and gets sorted — dedupe and rate limits protect the intake, not hide it.
2. **Featherweight by default.** Single self-contained binary, tiny container, zero external dependencies at runtime; every frontend byte must earn its place.
3. **Zero-friction intake.** Any landing page, any app: one POST with one public key.
4. **Operator clarity first.** The board optimizes for scanning and fast triage decisions, not for decoration.

## Accessibility & Inclusion

No product-specific standard was established yet; the board is an admin tool and should meet standard WCAG AA contrast and keyboard operation (inferred, labeled).
