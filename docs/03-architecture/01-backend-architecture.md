---
title: Backend Architecture
section: Architecture
slug: architecture/backend
order: 2
---

# Backend Architecture

The backend is a Rust 2021 application built with Axum, Tokio, SQLx, and SQLite.

## Module Map

| Module | Responsibility |
| --- | --- |
| `main.rs` | Load configuration, initialize pools, start maintenance, bind HTTP, and shut down gracefully |
| `lib.rs` | `AppState`, route table, CORS, body limits, security headers, and embedded assets |
| `config.rs` | Parse and validate environment variables |
| `db.rs` | Create pools, run migrations, enforce pragmas, and resolve database metadata |
| `auth.rs` | Sessions, Argon2id, origin checks, and trusted-proxy IP extraction |
| `settings.rs` | `AppSettings`, `DynamicGovernor` (`governor` `0.10`), and live `RuntimeSettings` |
| `audit.rs` | Transaction-safe audit event writes |
| `notifier.rs` | Bounded notification queue with `AtomicBool` fast-path when idle |
| `models.rs` | Serde DTOs, SQLx records, and shared input cleaners |
| `error.rs` | Map application and database failures to JSON HTTP responses |
| `routes/*` | Resource and action handlers |
| `bin/create_admin.rs` | Bootstrap a superadmin |
| `bin/seed.rs` | Populate development or benchmark data |

## Startup Sequence

```mermaid
sequenceDiagram
    participant Main
    participant Config
    participant DB
    participant Notifier
    participant HTTP

    Main->>Config: Read and validate environment
    Main->>DB: Initialize writer and reader pools
    DB->>DB: Run SQLx migrations
    Main->>Notifier: Create bounded webhook worker
    Main->>Main: Precompute dummy Argon2id hash
    Main->>HTTP: Bind address and serve router
```

The runtime uses Tokio's `current_thread` flavor to reduce overhead. SQLite writes use a pool with one connection, while reads use a separate pool with 2 connections by default on one core and 4 on a multicore host.

## State

`AppState` holds:

| Field | Purpose |
| --- | --- |
| `write_db` | Serialized SQLite mutations |
| `read_db` | Session and read-only request queries |
| `notifier` | Discord queue handle |
| `app_ingest_key` | Optional instance-wide ingest key; project keys live in `project_ingest_keys` |
| `cookie_secure` | Whether session cookies require HTTPS |
| `allowed_origins` | Exact browser origins allowed for mutations |
| `trust_proxy_headers` | Whether to trust proxy IP headers |
| `password_hash_limit` | Single-permit Argon2id concurrency guard |
| `dummy_password_hash` | Uniform timing for unknown login identities |
| `settings` | `RuntimeSettings` with hot-reloadable `governor` limiters (ingest, auth, invite) |

Ingest, auth, and invite rate limiting use direct `governor` (`0.10`, replacing `tower_governor`/`tonic`) wrapped in `RwLock<Arc<DefaultKeyedRateLimiter<String>>>`. Updating a rate or burst swaps in a fresh limiter (resetting its active buckets), and the 300 s maintenance loop runs `retain_recent()` on all three limiters.

## Request Processing

Most resource handlers follow this sequence:

1. Validate `Origin` for cookie-authenticated mutations.
2. Resolve the opaque session cookie and the current user.
3. Apply a superadmin or project-role authorization guard.
4. Validate input through DTOs and database metadata.
5. Run mutations in `BEGIN IMMEDIATE` transactions where atomicity matters.
6. Record audit events where administrative actions are involved.
7. Return JSON or `204 No Content`.

Read routes use the read pool and verify project membership or superadmin scope before returning cross-project data.

## Database Integration

- SQLx migrations run from `backend/migrations`.
- Every connection enables foreign-key enforcement.
- SQLite is in WAL mode with normal synchronous mode.
- Writes use explicit `BEGIN IMMEDIATE` transactions.
- Constraints reject duplicate names and keys and protect referenced records.
- Audit events intentionally have no foreign keys, preserving history after users or projects are deleted.

See [Database design](../05-reference/02-database.md) for the complete schema relationships.

## Shutdown

The server handles SIGINT and SIGTERM, stops accepting work, aborts the maintenance loop, closes the notifier channel so queued Discord messages drain, and closes both SQLite pools.

## Testing and Quality Gates

Use backend tests for SQLx constraints, router authorization, origin checks, migrations, and session behavior. Integration tests build the same `build_app(state)` router used in production.

| Check | Command |
| --- | --- |
| Compile | `cargo check --all-targets` |
| Format | `cargo fmt --check` |
| Lints | `cargo clippy --all-targets -- -D warnings` |
| Tests | `cargo test` |
| Reproducible release | `cargo build --release --locked --bin sibita` |

Keep migrations immutable: add a new migration for schema changes rather than editing an applied migration.
