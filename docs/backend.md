### 1. Code Audit (Bugs, Security & Footprint Issues)

#### High priority

- **SQLite PRAGMAs only apply to 1 of 4 connections** ([db.rs](file:///Users/suresh/projects/sibita/backend/src/db.rs#L27-L35)):
  `synchronous`, `cache_size`, and `busy_timeout` are **per-connection** settings (only `journal_mode = WAL` persists in the DB file header). Running them via `.execute(&pool)` only configures whichever single connection happens to be checked out; the other 3 keep defaults.
  **Fix:** Use `SqliteConnectOptions` (with `.journal_mode(Wal)`, `.synchronous(Normal)`, `.busy_timeout(...)`, `.pragma("cache_size", "-2000")`, `.pragma("journal_size_limit", "4194304")`, `.create_if_missing(true)`) so _every_ connection gets them.
- **Unbounded rate-limiter memory growth** ([main.rs](file:///Users/suresh/projects/sibita/backend/src/main.rs#L46-L52)):
  `tower_governor` stores an in-memory entry per IP and does **not** automatically evict old entries. Inside an 80 MB container, random traffic or spoofed IPs can grow this map until OOM kill.
  **Fix:** Periodically call `governor_limiter.retain_recent()` on a background `tokio::time::interval`. Also note `SmartIpKeyExtractor` trusts `X-Forwarded-For` / `X-Real-IP` headers — only use it behind a trusted reverse proxy that strips/overwrites those headers, otherwise anyone can bypass rate limiting.
- **Empty secret strings pass startup checks** ([main.rs](file:///Users/suresh/projects/sibita/backend/src/main.rs#L29-L30)):
  `env::var("ADMIN_SECRET")` succeeds if `ADMIN_SECRET=""`, which lets anyone send an empty header for admin access. Validate non-empty strings (and consider constant-time comparison via the `subtle` crate instead of `==` in [handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L62-L81)).
- **Discord webhook edge cases & ping injection** ([handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L140-L160)):
  - Combined `app + kind + status + priority + name + email + message` can exceed Discord's **2,000-character** `content` limit and silently fail.
  - User input can contain `@everyone` or `@here`. Add `"allowed_mentions": { "parse": [] }` to the JSON payload.
  - `let _ = http.post(...)` swallows delivery errors with zero visibility.
- **Public `/ingest` lets callers set `status` and `priority`** ([handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L31-L34), [handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L94-L103)):
  Any caller with the public ingest key can submit tickets as `priority: "high"` or `status: "done"`. Public submissions should usually hardcode `New` / `Normal` server-side.
- **Wide-open CORS on admin endpoints** ([main.rs](file:///Users/suresh/projects/sibita/backend/src/main.rs#L54-L57)):
  `allow_origin(Any).allow_methods(Any).allow_headers(Any)` applies to `/api/tickets` (`GET`/`PATCH`/`DELETE`), not just `/ingest`. Restrict origins for admin routes (or same-origin only since the React UI is embedded).

#### Medium priority

- **Swallowed errors & inaccurate HTTP status codes** ([handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L106-L120), [handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L195-L249)):
  - `update_ticket` returns `200 OK` even when `id` doesn't exist (check `res.rows_affected() == 0` -> `404`).
  - `delete_ticket` ignores DB errors (`let _ = ...`) and always returns `204` even on failure or missing ID.
  - Dedup query uses `.unwrap_or((0,))`, silently bypassing deduplication on DB error. Also, two anonymous submissions with empty `email` and empty `message` dedupe against each other globally.
- **No graceful shutdown** ([main.rs](file:///Users/suresh/projects/sibita/backend/src/main.rs#L78-L83)):
  `tokio` enables the `"signal"` feature in [Cargo.toml](file:///Users/suresh/projects/sibita/backend/Cargo.toml#L10), yet `axum::serve` never calls `.with_graceful_shutdown(...)` or `pool.close().await`. On `docker stop`, in-flight requests and Discord webhook tasks are cut off.
- **No structured logging & dead `RUST_LOG` env var** ([Dockerfile](file:///Users/suresh/projects/sibita/Dockerfile#L24)):
  `ENV RUST_LOG=info` does nothing because there's no `tracing` / `tracing-subscriber` crate — only `println!`.
- **Docker build reproducibility & version skew** ([Dockerfile](file:///Users/suresh/projects/sibita/Dockerfile#L10-L18)):
  - `COPY backend/Cargo.toml ./` omits `Cargo.lock` (so Docker builds can drift to newer crate versions). Copy both and run `cargo build --release --locked`.
  - Dockerfile pins `rust:1.85-alpine` while your local toolchain is `rustc 1.101.0`; keep them aligned so builds don't fail on edition/MSRV mismatches.
  - `Cargo.toml` enables unused `tower-http` feature `"limit"` (Axum's `DefaultBodyLimit` is used instead).
- **Missing `/health` endpoint** for Docker/uptime health checks.
- **Query/index mismatch** ([db.rs](file:///Users/suresh/projects/sibita/backend/src/db.rs#L48), [handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L106-L110), [handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L176-L183)):
  - `idx_tickets_filter ON tickets(app, status, priority, id DESC)` cannot accelerate the `ORDER BY CASE priority ... END` sort or the dedup query's `created_at` filter.
  - `list_tickets` hardcodes `LIMIT 500` with no pagination.
  - There is no retention/cleanup job, so SQLite grows forever on disk.
- **Tiny `rustfmt` diff:** `cargo fmt --check` flagged 1 line-wrapping diff in [handlers.rs](file:///Users/suresh/projects/sibita/backend/src/handlers.rs#L91).

---

### 2. What to Improve First (Highest ROI)

1. **Replace magic strings with Rust `enum`s** for `TicketKind`, `TicketStatus`, and `Priority` (with `#[derive(Serialize, Deserialize)]` and `#[serde(rename_all = "snake_case")]`). Invalid values are automatically rejected at the HTTP boundary and impossible to construct inside your code.
2. **Add a single `AppError` enum** (using `thiserror` + implementing Axum's `IntoResponse`) so handlers use `?` cleanly instead of `if res.is_err() { return ... }` and never silently swallow errors.
3. **Move DB setup to `SqliteConnectOptions` + `sqlx::migrate!()`** (`migrations/0001_init.sql`) instead of `CREATE TABLE IF NOT EXISTS` inside startup code.
4. **Add `tracing` + `tracing-subscriber`** (compact format, `env-filter`) so `RUST_LOG` actually works and Discord/DB failures are observable.
5. **Add graceful shutdown + `/health` + rate-limiter eviction task.**
6. **Tighten config parsing** into a `Config::from_env()` struct that validates non-empty secrets and parses `DISCORD_WEBHOOK_URL` once into `Option<reqwest::Url>`.

---

### 3. Recommended Project Organization

Right now 3 files (`main.rs`, `db.rs`, `handlers.rs`) is actually **great** for a 400-line service — don't over-abstract it into Java-style layers. When it grows past ~600–1,000 lines, split cleanly by responsibility:

```text
backend/
├── Cargo.toml
├── Cargo.lock
├── migrations/
│   └── 0001_create_tickets.sql   # versioned SQLite schema changes
├── src/
│   ├── main.rs                   # wire config, pool, router, graceful shutdown
│   ├── lib.rs                    # exposes build_app(state) -> Router (for tests!)
│   ├── config.rs                 # Config::from_env() + validation
│   ├── error.rs                  # AppError -> HTTP status + JSON body
│   ├── db.rs                     # SQLite pool init + migrations
│   ├── models.rs                 # Ticket, enums (Kind, Status, Priority), DTOs
│   ├── auth.rs                   # extractors / constant-time key checks
│   ├── notifier.rs               # Discord webhook client (length cap, mentions off)
│   └── routes/
│       ├── mod.rs
│       ├── health.rs
│       ├── ingest.rs
│       └── tickets.rs
└── tests/
    └── api.rs                    # end-to-end HTTP tests with in-memory SQLite
```

The single biggest architectural upgrade for beginners is extracting **`build_app(state: Arc<AppState>) -> Router` into `src/lib.rs`**. Both `main.rs` and your integration tests call the exact same router.

---

### 4. Testing, Linting & Quality Checks in Rust

Rust has unusually strong built-in tooling — you need almost no third-party setup:

| Check                   | Command                                                 | What it catches                                   |
| ----------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| **Compiler / types**    | `cargo check --all-targets`                             | Ownership, types, lifetimes, missing match arms   |
| **Linter**              | `cargo clippy --all-targets -- -D warnings`             | Bugs, unidiomatic Rust, perf mistakes (run in CI) |
| **Formatter**           | `cargo fmt --check`                                     | Consistent style (matches `rustfmt` everywhere)   |
| **Tests**               | `cargo test`                                            | Unit tests + integration tests + doc tests        |
| **Security advisories** | `cargo audit` (install via `cargo install cargo-audit`) | Known CVEs in `Cargo.lock`                        |
| **Deps / licenses**     | `cargo deny check` (optional)                           | Duplicate crates, banned licenses, advisories     |

**How testing works in Rust:**

- **Unit tests** live inside the same file under `#[cfg(test)] mod tests { ... }` — compiled only during `cargo test`, zero impact on release binary size. Use these for pure logic (validation, truncation, Discord payload formatting, constant-time auth checks).
- **Integration tests** live in `backend/tests/*.rs` and test the app through its public API (`lib.rs`). With **SQLite**, you can spin up a fresh `sqlite::memory:` pool per test in milliseconds and send fake HTTP requests straight into Axum's `Router` using `tower::ServiceExt::oneshot(...)` (no real TCP port needed!).
- **Recommended `dev-dependencies`** (never included in your prod binary):
  - `tower = { version = "0.5", features = ["util"] }` (for `oneshot`)
  - `http-body-util = "0.1"` (to read JSON response bodies)
  - `tokio = { version = "1", features = ["macros", "rt"] }`

Tip: Add `[lints.clippy]` in `Cargo.toml` (e.g., `pedantic` selectively or `unwrap_used = "warn"` in handlers) to prevent accidental `.unwrap()` panics in request paths.

---

### 5. Maintainability & Scalability

- **Maintainability:**
  - Use `sqlx::QueryBuilder` in `list_tickets` instead of `(? = '' OR col = ?)` tricks — easier to read, easier to add filters (`kind`, `priority`, `q`, cursor pagination), and lets SQLite actually pick indexes.
  - Validate input length **and** format centrally in a small DTO method or `validator` helper rather than scattering `.chars().take(...)`.
  - Keep `migrations/` immutable (never edit an applied migration; add `0002_...sql`).
  - Run a small CI workflow: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`.
- **Scalability:**
  - For a ticket/waitlist inbox, **SQLite in WAL mode handles thousands of reads/sec and hundreds of writes/sec on a single node** — you almost certainly won't outgrow it soon.
  - Keep writes fast and short (no HTTP calls while holding a DB transaction — you already do this right by spawning Discord after `INSERT`).
  - Add **cursor pagination** (`WHERE id < ? LIMIT 50`) instead of `LIMIT 500`.
  - Add a **bounded background queue** (`tokio::sync::mpsc::channel(100)`) for Discord notifications instead of spawning unbounded `tokio::spawn` tasks; that also caps memory spikes and lets you retry/log cleanly.
  - Store `priority` as an integer (`0/1/2` or sort via generated column / index) so sorting stays index-friendly.
  - If you ever need multi-instance horizontal scaling, swap SQLite for Postgres — `sqlx` makes that straightforward once queries live cleanly behind small repository functions.

---

### 6. How It Behaves Under Minimal CPU & Memory (`0.5 CPU`, `80 MB RAM`)

Your container limits in [deploy.sh](file:///Users/suresh/projects/sibita/deploy.sh#L25-L27) (`--memory="80m"`, `--cpus="0.5"`) are realistic for this stack — a lean Rust + embedded UI + SQLite binary typically idles around **8–20 MB RSS**. Here is where your memory _actually_ goes:

1. **SQLite caches & worker threads (`max_connections(4)` is bigger than it looks):**
   - `sqlx`'s SQLite pool spawns **1 OS worker thread per connection**.
   - `PRAGMA cache_size = -4000` is **~4 MB per connection** — so once properly applied to all 4 connections, SQLite alone could claim **~16 MB** (20% of your 80 MB budget).
   - **Tuning:** Drop to `max_connections(2)` and `cache_size = -2000` (2 MB each = 4 MB max), plus `PRAGMA journal_size_limit = 4194304;` (caps `.db-wal` growth). Leave `mmap_size = 0` (default) because mapped file pages count against container memory in cgroup v2.
2. **Tokio runtime:**
   - [main.rs](file:///Users/suresh/projects/sibita/backend/src/main.rs#L22-L23) uses `worker_threads = 2`, which is already sensible. For a `--cpus="0.5"` I/O-bound service, `#[tokio::main(flavor = "current_thread")]` drops thread stacks and cross-thread scheduling overhead further while still handling high concurrency (blocking SQLite work already runs on `sqlx`'s worker threads).
3. **HTTP client (`reqwest`):**
   - Sharing one `reqwest::Client` in `AppState` is right. You can add `.pool_max_idle_per_host(1)` and a short `.pool_idle_timeout(...)` so idle TLS buffers don't linger.
4. **Rate limiter (`tower_governor`):**
   - Must call `retain_recent()` periodically (see audit item #1) or it becomes the #1 OOM risk in an 80 MB container.
5. **Release binary profile ([Cargo.toml](file:///Users/suresh/projects/sibita/backend/Cargo.toml#L19-L23)):**
   - Already has `opt-level = "z"`, `lto = true`, `codegen-units = 1`, `strip = true`.
   - Adding `panic = "abort"` removes unwinding tables (smaller binary, slightly less memory; Docker restarts on crash anyway).
   - `rust-embed` serves compressed assets directly if built with compression features, keeping resident size small.
6. **Note on `.env` vs Docker volume:**
   - `.env` currently points to relative `sqlite:tickets.db?mode=rwc`, whereas [.env.example](file:///Users/suresh/projects/sibita/.env.example#L4) uses `sqlite:/data/tickets.db?mode=rwc` to match `-v "$DATA_DIR:/data"` in [deploy.sh](file:///Users/suresh/projects/sibita/deploy.sh#L30). Make sure prod uses `/data/tickets.db` so tickets survive container restarts.
