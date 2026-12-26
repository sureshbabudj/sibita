# Implementation Plan: Apps & Kinds (Clean Schema with Real FKs)

Since existing data can be reset, we can use a clean normalized schema with real SQLite foreign keys — no `slug` duplication, no backfill hacks, and DB-level integrity.

## 1. Model

- **App:** `{ id, name, inherit_global_kinds, kinds }`
  - `id`: `INTEGER PRIMARY KEY`
  - `name`: unique (case-insensitive)
  - `inherit_global_kinds`:
    - `true` (`1`, default): app sees **global kinds + its own kinds** (app-scoped kind with same `name` overrides the global one).
    - `false` (`0`): app is **completely scoped** to its own kinds only.
  - `kinds`: resolved list of effective kinds for the app.
- **Kind:** `{ id, app_id, name, scope }`
  - `app_id IS NULL` → `scope: "global"`
  - `app_id = <app.id>` → `scope: "app"`
- **Ticket:** stores `app_id` and `kind_id` foreign keys (`ON DELETE RESTRICT`).

Out of scope for v1: per-app ingest keys, per-app Discord webhooks, soft deletes/archiving, drag-and-drop sorting UI.

---

## 2. Database Schema (`migrations/0003_apps_and_kinds.sql`)

Also enable `.foreign_keys(true)` in `SqliteConnectOptions` ([db.rs](file:///Users/suresh/projects/sibita/backend/src/db.rs)) — SQLite disables FK enforcement by default unless turned on per connection.

```sql
DROP TABLE IF EXISTS tickets;

CREATE TABLE apps (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    inherit_global_kinds INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE kinds (
    id INTEGER PRIMARY KEY,
    app_id INTEGER REFERENCES apps(id) ON DELETE CASCADE, -- NULL = global
    name TEXT NOT NULL COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- SQLite treats NULLs as distinct in UNIQUE constraints; partial indexes enforce uniqueness per scope.
CREATE UNIQUE INDEX idx_kinds_global_name
    ON kinds(name) WHERE app_id IS NULL;
CREATE UNIQUE INDEX idx_kinds_app_name
    ON kinds(app_id, name) WHERE app_id IS NOT NULL;

CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
    kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE RESTRICT,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    priority TEXT NOT NULL DEFAULT 'normal',
    priority_rank INTEGER NOT NULL DEFAULT 2,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_tickets_filter ON tickets(app_id, status, priority_rank, id DESC);
CREATE INDEX idx_tickets_dedup ON tickets(app_id, created_at);

-- Default global kinds.
INSERT INTO kinds (app_id, name) VALUES
    (NULL, 'waitlist_ios'),
    (NULL, 'waitlist_android'),
    (NULL, 'bug'),
    (NULL, 'feedback');
```

### Why this is cleaner
- **No `slug` vs `name` confusion:** `id` is the stable identifier everywhere; `name` can be renamed freely without breaking tickets or integrations.
- **No orphan race conditions:**
  - Deleting an **app** with tickets fails at the DB level (`RESTRICT` → `409 Conflict`).
  - Deleting an empty **app** automatically cleans up its app-scoped kinds (`CASCADE`).
  - Deleting a **kind** used by any ticket fails at the DB level (`RESTRICT` → `409 Conflict`).
- **Toggling `inherit_global_kinds` from `1` → `0`:** Allowed immediately for new/updated tickets; existing tickets keep their valid `kind_id` FK for history.

---

## 3. Effective Kind Resolution

For an app `(id, inherit_global_kinds)`:

- `inherit_global_kinds = 0`:
  ```sql
  SELECT id, app_id, name, created_at
  FROM kinds
  WHERE app_id = ?
  ORDER BY id ASC
  ```
- `inherit_global_kinds = 1` (app-scoped row wins on case-insensitive `name` match):
  ```sql
  SELECT id, app_id, name, created_at
  FROM kinds
  WHERE app_id = ?
     OR (app_id IS NULL AND name NOT IN (SELECT name FROM kinds WHERE app_id = ?))
  ORDER BY id ASC
  ```

Include `"scope": "global" | "app"` (derived from `app_id.is_none()`) in JSON responses.

---

## 4. API Surface

All `/api/*` routes require `x-admin-secret` (same-origin, no wildcard CORS). `/ingest` remains public with `x-app-key`, rate limit, and scoped CORS.

### Apps CRUD

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/api/apps` | — | `200` `App[]` (each includes resolved `kinds: Kind[]`) |
| `GET` | `/api/apps/{id}` | — | `200` `App` (with resolved `kinds`) / `404` |
| `POST` | `/api/apps` | `{ name, inherit_global_kinds? }` (default `true`) | `201` `App` / `400` / `409` duplicate name |
| `PATCH` | `/api/apps/{id}` | `{ name?, inherit_global_kinds? }` | `200` `App` / `400` / `404` / `409` |
| `DELETE` | `/api/apps/{id}` | — | `204` / `404` / `409` if tickets exist |

### Global Kinds CRUD

| Method | Path | Body | Response |
|---|---|---|---|
| `GET` | `/api/kinds` | — | `200` `Kind[]` (`app_id: null`, `scope: "global"`) |
| `POST` | `/api/kinds` | `{ name }` | `201` `Kind` / `400` / `409` duplicate global name |
| `PATCH` | `/api/kinds/{id}` | `{ name }` | `200` `Kind` / `400` / `404` / `409` |
| `DELETE` | `/api/kinds/{id}` | — | `204` / `404` / `409` if referenced by tickets |

### App-Scoped Kinds CRUD

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/api/apps/{app_id}/kinds` | `?effective=true\|false` (default `true`) | `200` `Kind[]` / `404` unknown app |
| `POST` | `/api/apps/{app_id}/kinds` | `{ name }` | `201` `Kind` / `400` / `404` / `409` duplicate on app |
| `PATCH` | `/api/apps/{app_id}/kinds/{kind_id}` | `{ name }` | `200` `Kind` / `400` / `404` if not owned by `app_id` / `409` |
| `DELETE` | `/api/apps/{app_id}/kinds/{kind_id}` | — | `204` / `404` / `409` if referenced by tickets |

### Existing Ticket & Ingest Endpoints (Updated Contracts)

- **`POST /ingest`**
  - Body: `{ app_id, kind_id, name?, email?, message?, website? }`
  - Reject unknown `app_id` → `400 Bad Request`.
  - Reject `kind_id` not in that app's effective kinds → `400 Bad Request`.
  - Dedup query keys on `(app_id, email, message)` within the last 5 minutes.
  - Honeypot (`website` non-empty) keeps silent `201` without storing/notifying.
  - Discord notifier displays `app_name` and `kind_name`.
- **`GET /api/tickets`**
  - Query params: `app_id?`, `kind_id?`, `status?`, `priority?`, `before_id?`, `limit?` (`1..=500`).
  - Returns `Ticket[]` joined with `apps` and `kinds`:
    `{ id, app_id, app_name, kind_id, kind_name, name, email, message, status, priority, created_at }`
- **`PATCH /api/tickets/{id}`**
  - Body: `{ app_id?, kind_id?, name?, email?, message?, status?, priority? }`
  - If `app_id` or `kind_id` is supplied, validate the resulting `(app_id, kind_id)` pair against effective kinds before updating (`400` if disallowed).
- **`DELETE /api/tickets/{id}`**
  - Unchanged (`204` / `404`).

---

## 5. Backend File Changes (`backend/`)

No new Rust crates needed.

1. **`migrations/0003_apps_and_kinds.sql`** — Schema above (delete/reset local `backend/tickets.db` if needed; migration also drops `tickets` cleanly).
2. **[db.rs](file:///Users/suresh/projects/sibita/backend/src/db.rs)**
   - Add `.foreign_keys(true)` to `SqliteConnectOptions`.
   - Shared helpers: `fetch_app_with_kinds`, `list_apps_with_kinds`, `list_kinds_for_app`, `check_kind_allowed_for_app`.
3. **[error.rs](file:///Users/suresh/projects/sibita/backend/src/error.rs)**
   - Add `AppError::Conflict(&'static str)` → `409 Conflict`.
   - Map SQLite constraint error codes (`SQLITE_CONSTRAINT_UNIQUE` / `SQLITE_CONSTRAINT_FOREIGNKEY`, i.e. `2067` / `787` / `1811`) directly to `409 Conflict` instead of `500`.
4. **[models.rs](file:///Users/suresh/projects/sibita/backend/src/models.rs)**
   - Replace `TicketKind` enum with `App`, `Kind`, `KindScope`, and create/update DTOs.
   - Update `Ticket` (`app_id`, `app_name`, `kind_id`, `kind_name`), `IngestPayload`, `ListParams`, `UpdatePayload`.
5. **[routes/apps.rs](file:///Users/suresh/projects/sibita/backend/src/routes/apps.rs)** (new) & **[routes/kinds.rs](file:///Users/suresh/projects/sibita/backend/src/routes/kinds.rs)** (new) — CRUD handlers; export from `routes/mod.rs` and mount in [lib.rs](file:///Users/suresh/projects/sibita/backend/src/lib.rs).
6. **[routes/ingest.rs](file:///Users/suresh/projects/sibita/backend/src/routes/ingest.rs)**, **[routes/tickets.rs](file:///Users/suresh/projects/sibita/backend/src/routes/tickets.rs)**, **[notifier.rs](file:///Users/suresh/projects/sibita/backend/src/notifier.rs)** — Switch from string `app`/`kind` to `app_id`/`kind_id` + display names for Discord.
7. **[tests/api.rs](file:///Users/suresh/projects/sibita/backend/tests/api.rs)** — Rewrite fixtures to create apps/kinds via API first.

---

## 6. Frontend File Changes (`frontend/src/`)

1. **[types.ts](file:///Users/suresh/projects/sibita/frontend/src/types.ts)** — Add `AppRecord`, `KindRecord`, update `Ticket` (`app_id`, `app_name`, `kind_id`, `kind_name`), `TicketPatch`, and `IngestPayload`.
2. **[lib/api.ts](file:///Users/suresh/projects/sibita/frontend/src/lib/api.ts)** — Add CRUD methods for `/api/apps`, `/api/kinds`, and `/api/apps/:id/kinds`; switch `listTickets` filter params to `app_id` / `kind_id`.
3. **[lib/tickets.ts](file:///Users/suresh/projects/sibita/frontend/src/lib/tickets.ts)** — Match counts by `app_id` instead of string name.
4. **[components/AppRail.tsx](file:///Users/suresh/projects/sibita/frontend/src/components/AppRail.tsx)** — Render `apps: AppRecord[]` (shows apps with 0 tickets immediately).
5. **[components/CreateTicketDialog.tsx](file:///Users/suresh/projects/sibita/frontend/src/components/CreateTicketDialog.tsx)** — App `<Select>` populated from `apps`; kind `<Select>` populated from the selected app's `kinds`.
6. **[components/TicketEditDialog.tsx](file:///Users/suresh/projects/sibita/frontend/src/components/TicketEditDialog.tsx) & [components/TicketRow.tsx](file:///Users/suresh/projects/sibita/frontend/src/components/TicketRow.tsx)** — Render `ticket.app_name` / `ticket.kind_name`; kind dropdown sourced from the app's `kinds`.
7. **New `components/ManageCatalogDialog.tsx`** — Two tabs:
   - **Apps:** list, create (`name`, `inherit_global_kinds`), rename/toggle, delete (shows `409` error when tickets exist).
   - **Kinds:** pick scope (`Global` or an app), list with `Global` / `App` badge, create/rename/delete.
8. **[App.tsx](file:///Users/suresh/projects/sibita/frontend/src/App.tsx)** — Fetch `apps` + `globalKinds` alongside tickets; refresh on catalog changes.
9. **Tests** — Update `api.test.ts`, `App.test.tsx`, `CreateTicketDialog.test.tsx`, `tickets.test.ts`.

---

## 7. Implementation Order

1. `0003_apps_and_kinds.sql` + `.foreign_keys(true)` + `error.rs` constraint mapping + `models.rs` + `db.rs` helpers.
2. `routes/apps.rs`, `routes/kinds.rs`, mount in `lib.rs`.
3. Update `routes/ingest.rs`, `routes/tickets.rs`, `notifier.rs`.
4. Update & run backend checks (`cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`).
5. Update frontend types, API client, components, `ManageCatalogDialog`, and tests.
6. Run frontend checks (`npm --prefix frontend test && npm --prefix frontend run build`).

---

## 8. Key Test Cases

- **App CRUD:** create (returns default 4 global kinds when `inherit_global_kinds = true`, `[]` when `false`), duplicate name (case-insensitive) → `409`, rename updates `app_name` returned on existing tickets automatically, delete empty app (cascades its app-scoped kinds) → `204`, delete app with tickets → `409`.
- **Global kinds CRUD:** create, duplicate → `409`, rename updates `kind_name` on existing tickets automatically, delete unused → `204`, delete referenced by ticket → `409`.
- **App-scoped kinds CRUD:** same name allowed on two different apps; cross-app `PATCH`/`DELETE` returns `404`; global kind via app route returns `404`.
- **Inheritance & isolation:**
  - `inherit_global_kinds = true`: `app.kinds` has global + app-scoped kinds; app-scoped kind with same name (case-insensitive) overrides global row.
  - `inherit_global_kinds = false`: `app.kinds` has **only** app-scoped kinds; `/ingest` with a global `kind_id` → `400`; `/ingest` with app-scoped `kind_id` → `201`.
- **Ticket moves:** `PATCH /api/tickets/{id}` rejects switching to an `(app_id, kind_id)` pair disallowed by that app (`400`).
- **Frontend:** `AppRail` shows 0-ticket apps; `CreateTicketDialog` swaps kinds when changing app; `ManageCatalogDialog` surfaces `409` delete errors.
