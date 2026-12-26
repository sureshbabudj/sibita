# Sibita — User Management Architecture Document (Final, Security-Hardened v2)

**Status:** Final Implementation Plan (Option D — SQLite-Backed Opaque Sessions) — **finalized: open items decided, implementation bugs fixed, all security findings applied**
**Stack:** Rust + Axum + SQLite + secure cookies
**Deployment:** Single instance, 80 MB RAM, 0.5 CPU, small user group
**Revision note:** Incorporates schema/naming corrections (`app` → `project`), global admin/bootstrap model, codebase integration (`main.rs` 300 s tick, `db.rs` pool/cache, `sqlx` 0.8 `BEGIN IMMEDIATE`, Tokio `current_thread` + `spawn_blocking`, frontend migration), decided parameters (roles, email-only login, 7-day TTLs, Argon2id), implementation-level fixes (`OwnedSemaphorePermit`, expired-invite re-invite, Branch B hijack check, Branch A username, invite link leakage, role `CHECK`, read-only read pool, epoch comparisons, `ADMIN_SECRET` retirement), prior security hardening (atomic last-superadmin and last-owner guards, fragment invite token with exchange/cleanup and redaction, Origin validation on all cookie-authenticated mutations, `PRAGMA foreign_keys=ON`, bounded rate-limiter with proxy-trust policy, email canonicalization, uniform login failures, single-transaction acceptance), and **v2 amendments** (mandatory session revocation on disable with re-enable = fresh login; last-owner guard extended across user disable/delete counting **active** owners; disabled-account Argon2id timing; CORS policy; audit-event and retention policy; ASCII-only username policy).

---

## 1. Purpose and Scope

This document defines Sibita's user management architecture across five domains:

1. **User Management** — accounts, credentials, lifecycle, disabling, global admin/bootstrap
2. **Roles** — per-project membership, global superadmin, permission enforcement
3. **Invitations** — invite creation, delivery, acceptance, revocation, single-use atomicity
4. **Sessions** — opaque session tokens, validation, revocation, cleanup
5. **Concurrency** — SQLite read/write strategy, Argon2id memory and queue guard, capacity validation

Plus cross-cutting: **audit events**, **CORS**, **canonicalization**, and **security controls**.

---

## 2. Context

Sibita runs as a **single instance** in a constrained container (**80 MB RAM, 0.5 CPU**) serving a **relatively small group of users**. It already uses SQLite on a persistent volume and includes ticket management, Discord forwarding, an embedded frontend, and per-project membership. The codebase uses **`projects` / `project_id`** everywhere (migration `0001_initial.sql`), not `app`.

The design was triggered by the **token revocation problem**: with stateless JWTs, logout only removes the browser's copy — the token remains valid until expiry. **There is no way to guarantee immediate server-side revocation of an already-issued, otherwise valid JWT without checking additional state or rotating signing keys.**

After comparing stateless JWT, JWT + revocation list, JWT + user token version, opaque sessions, short-lived access + refresh tokens, and cached opaque sessions, **Option D (SQLite-backed opaque sessions)** was selected.

---

## 3. Goals

- **Immediate server-side revocation** on logout, account disable, password change, or admin removal
- **Per-device and all-device logout** with multi-device support
- **Strong security** against token theft, XSS, CSRF, brute force, session fixation, invitation replay, and account enumeration
- **Global administration** (bootstrap, projects, global Kinds/Statuses, user disabling, cross-project ticket visibility)
- **Per-project roles** with backend-enforced permissions and invariant of at least one **active** owner
- **Predictable, minimal memory overhead** within 80 MB / 0.5 CPU
- **Few moving parts** — no Redis, no distributed session management, no refresh-token infrastructure, no JWT revocation lists
- **Auditable administrative actions** with bounded, access-controlled retention
- **Empirically validated capacity** through container-level benchmarking

> _"The goal isn't zero database queries. It's secure authentication with predictable, minimal overhead."_

---

## 4. Constraints

| Constraint                               | Implication                                                                                                           |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **80 MB RAM**                            | Limits concurrent Argon2id operations, connection pool + page cache, request concurrency, limiter state, audit buffer |
| **0.5 CPU**                              | Limits password hashing throughput and concurrent request processing                                                  |
| **Single instance**                      | No distributed session management or Redis needed                                                                     |
| **SQLite only**                          | Sessions, invitations, audit persisted in SQLite; no external store                                                   |
| **Small user group**                     | Justifies simple architecture over JWT/refresh-token infrastructure                                                   |
| **Existing stack**                       | Rust + Axum + SQLite + secure cookies retained                                                                        |
| **Tokio `current_thread` runtime**       | `main.rs` uses current-thread Tokio → blocking Argon2id **must** run via `spawn_blocking`                             |
| **No invented numbers**                  | Capacity must be measured against the actual binary                                                                   |
| **SQLite single-writer**                 | Architectural fact; write contention managed, not eliminated                                                          |
| **Reverse-proxy deployments**            | Log redaction and Origin/proxy-trust policy must be explicit                                                          |
| **Compliance jurisdiction undetermined** | Audit records provided; a compliance claim requires the deployment jurisdiction and applicable rules first            |

---

## 5. Data Model

```
users
  id                INTEGER PRIMARY KEY
  email             TEXT NOT NULL UNIQUE COLLATE NOCASE   -- ASCII-canonicalized (§6.1.1)
  username          TEXT NOT NULL UNIQUE COLLATE NOCASE   -- ASCII-only, display only (§6.1.2)
  password_hash     TEXT NOT NULL
  is_active         INTEGER NOT NULL DEFAULT 1
  is_superadmin     INTEGER NOT NULL DEFAULT 0
  created_at        INTEGER NOT NULL                      -- Unix epoch seconds (UTC)

sessions
  id                INTEGER PRIMARY KEY
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
  token_hash        TEXT NOT NULL UNIQUE
  expires_at        INTEGER NOT NULL
  created_at        INTEGER NOT NULL

invitations
  id                INTEGER PRIMARY KEY
  project_id        INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE
  email             TEXT NOT NULL COLLATE NOCASE
  role              TEXT NOT NULL CHECK (role IN ('owner','editor','viewer'))
  token_hash        TEXT NOT NULL UNIQUE
  expires_at        INTEGER NOT NULL
  accepted_at       INTEGER
  created_at        INTEGER NOT NULL

project_members
  project_id        INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
  role              TEXT NOT NULL CHECK (role IN ('owner','editor','viewer'))
  PRIMARY KEY (project_id, user_id)

audit_events
  id                INTEGER PRIMARY KEY
  ts                INTEGER NOT NULL                      -- Unix epoch seconds (UTC)
  actor_user_id     INTEGER                              -- NULL for system/bootstrap
  target_user_id    INTEGER
  project_id        INTEGER
  action            TEXT NOT NULL                        -- e.g. user.disable, role.change, invite.revoke
  outcome           TEXT NOT NULL CHECK (outcome IN ('allowed','denied'))
  request_id        TEXT                                 -- correlation ID from middleware
  detail            TEXT                                 -- structured JSON; NEVER secrets

tickets
  ... existing ...
  project_id        INTEGER NOT NULL REFERENCES projects(id) ON DELETE RESTRICT
```

**Mandatory indexes / constraints:**

```sql
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON invitations(email);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_events(ts);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_events(actor_user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invitations_pending_unique
  ON invitations(project_id, email COLLATE NOCASE)
  WHERE accepted_at IS NULL;
```

**Timestamp rule:** Unix epoch integers (UTC seconds) everywhere; `unixepoch()` or bound `i64` in all comparisons.

**Foreign-key enforcement (must-fix):** `PRAGMA foreign_keys=ON` on **every** writer and reader connection. Without it, declared `CASCADE`/`RESTRICT` rules silently do not run.

**Delete rules:** `project_members`, `invitations`, `sessions` → `ON DELETE CASCADE`; `tickets` → `ON DELETE RESTRICT`.

Verify session lookups with `EXPLAIN QUERY PLAN` — `SEARCH ... USING INDEX`, never `SCAN`.

---

## 6. User Management

### 6.1 Account Fields and Canonicalization

| Field           | Purpose                                                |
| --------------- | ------------------------------------------------------ |
| `id`            | Primary key                                            |
| `email`         | Login identifier; unique; ASCII-canonicalized (§6.1.1) |
| `username`      | Display only; unique; ASCII-only (§6.1.2)              |
| `password_hash` | Argon2id hash — never raw                              |
| `is_active`     | Checked on every authenticated request                 |
| `is_superadmin` | Global administrator flag (§7.2)                       |
| `created_at`    | Unix epoch seconds (UTC)                               |

**Login identifier (decided):** Email only.

#### 6.1.1 Email Canonicalization Policy

Restrict supported email addresses to **ASCII** (validate at registration and invitation creation). Canonicalize before storage, comparison, and uniqueness: lowercase domain, and lowercase ASCII local part. Store the canonical value. Do not rely on `NOCASE`/`eq_ignore_ascii_case` for Unicode folding. Non-ASCII addresses are rejected.

#### 6.1.2 Username Policy

**Restrict usernames to ASCII** and rely on the existing `UNIQUE COLLATE NOCASE` constraint (which folds ASCII correctly). Reject non-ASCII usernames with a clear validation error. Do not claim Unicode case-insensitive uniqueness without implementing normalization + a normalized unique key.

### 6.2 Bootstrap, Global Admin, and Atomic Last-Superadmin Guard

- `is_superadmin INTEGER NOT NULL DEFAULT 0` on `users`.
- **Bootstrap CLI binary** (like `backend/src/bin/seed.rs`) creates the first superadmin. Alternative: env-seed once if `users` is empty.
- **Superadmin capabilities:** create/delete projects, manage global Kinds (`/api/kinds`) and Statuses (`/api/statuses`), disable/delete users, view `GET /api/tickets` across all projects.
- **Non-superadmin `GET /api/tickets` without `project_id`** filters to projects where the user has a `project_members` row.

**Last-superadmin guard (must-fix — atomic):** Disabling, deleting, or **demoting** a user happens in a **single `BEGIN IMMEDIATE` transaction**:

```
BEGIN IMMEDIATE
  count active superadmins (is_superadmin = 1 AND is_active = 1)
  if the mutation would leave 0 active superadmins → ROLLBACK, 409 Conflict
  apply mutation
COMMIT
```

`BEGIN IMMEDIATE` serializes the count and mutation against other writers.

### 6.3 Registration / Password Setting

- Argon2id on a **bounded blocking worker** (`spawn_blocking`), semaphore(1) with `try_acquire_owned()` and permit moved into the closure (§10.2).
- All password operations pass through the same semaphore.
- No plaintext password logged or stored.

### 6.4 Account Disabling (Revocation) — Mandatory Session Revocation

```sql
UPDATE users SET is_active = 0 WHERE id = ?;
```

**Must-fix (atomic, in one `BEGIN IMMEDIATE` transaction):**

1. Apply the **last-superadmin guard** (§6.2).
2. Apply the **last-active-project-owner guard** across **every affected project** (§6.6.1).
3. **Delete all sessions for the user** in the same transaction:

```sql
DELETE FROM sessions WHERE user_id = ?;
```

4. Commit or roll back together.

**Re-enable semantics:** Re-enabling is an explicit admin action; previously issued sessions were deleted and are **not** restored — the user must log in fresh. Retained `project_members` rows are reviewed on reactivation (the admin UI surfaces memberships; the invariant in §6.6.1 is re-checked on re-enable).

### 6.5 Password Change

- Verify old password (Argon2id, semaphore-limited, `spawn_blocking`)
- Store new Argon2id hash
- **Revoke all sessions** (`DELETE FROM sessions WHERE user_id = ?`) in the same transaction
- User logs in again with the new password

### 6.6 Admin Access Removal and Atomic Last-Active-Owner Guards

- Remove project membership: `DELETE FROM project_members WHERE project_id = ? AND user_id = ?`
- Optionally revoke sessions: `DELETE FROM sessions WHERE user_id = ?`
- Backend permission checks enforce project access on every request

#### 6.6.1 Last-Active-Project-Owner Guard (must-fix — atomic, active owners only)

**Definition:** an **active owner** is a row in `project_members` with `role = 'owner'` joined to `users.is_active = 1`. An inactive user's owner row does **not** count as coverage.

**Scope of the guard:** the invariant "every project has at least one active owner" must hold after:

- membership removal (`DELETE FROM project_members`),
- role demotion (`UPDATE project_members SET role = ?` away from `owner`),
- **user disable** (`UPDATE users SET is_active = 0`),
- **user deletion** (which cascades `project_members`).

**Transaction pattern (same `BEGIN IMMEDIATE` for every one of the above):**

```
BEGIN IMMEDIATE
  -- last-superadmin guard (if applicable, §6.2)
  -- for user disable/delete: for EVERY project the user is an owner of:
  count active owners per affected project
     (SELECT COUNT(*) FROM project_members pm
      JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = ? AND pm.role = 'owner' AND u.is_active = 1)
  if any affected project would be left with 0 active owners
     → ROLLBACK, 409 Conflict (require owner reassignment first)
  apply mutation (membership change / disable + session delete / delete)
COMMIT
```

**Superadmin recovery path:** a superadmin may assign an `owner` to a project regardless of membership — documented recovery route if a project is ever left ownerless by an out-of-band change.

### 6.7 Account Deletion

Same atomic pattern as disable (§6.4/§6.6.1):

- last-superadmin guard,
- last-active-owner guard **across every project the user owns** (deletion cascades `project_members`, so the guard must run before the cascade),
- sessions cascade via FK (with `foreign_keys=ON`), but explicitly delete in the transaction for clarity,
- audit event recorded (§12).

---

## 7. Roles

### 7.1 Per-Project Roles — Decided

Three roles: **`owner` / `editor` / `viewer`**.

| Permission                      | owner | editor | viewer |
| ------------------------------- | ----- | ------ | ------ |
| View project tickets            | ✅    | ✅     | ✅     |
| Create tickets                  | ✅    | ✅     | ❌     |
| Edit ticket content/status      | ✅    | ✅     | ❌     |
| Delete tickets                  | ✅    | ❌     | ❌     |
| Manage project members          | ✅    | ❌     | ❌     |
| Modify project settings         | ✅    | ❌     | ❌     |
| View project reports/statistics | ✅    | ✅     | ✅     |

Enforced by `CHECK (role IN ('owner','editor','viewer'))` on `project_members.role` and `invitations.role`.

### 7.2 Global Superadmin

`users.is_superadmin` grants global capabilities (§6.2), independent of project roles.

### 7.3 Enforcement

- Backend-enforced on every request.
- Flow: valid session → `users.is_active` → (project-scoped routes) `project_members` row for `(project_id, user_id)` → role satisfies permission.
- Superadmin bypasses the membership check but is explicitly flagged.
- `GET /api/tickets` without `project_id`: superadmin sees all; non-superadmin filtered to `project_members`.

### 7.4 Role Assignment

- Assigned at invitation acceptance (§8.4) using the invitation's `role`.
- Changed by an admin — subject to the **last-active-owner guard** (§6.6.1).
- Removing access = deleting the `project_members` row — subject to the guard.

---

## 8. Invitations

### 8.1 Token Discipline and Leakage Hardening

| Step               | Mechanism                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Generate token     | CSPRNG (`getrandom`), 32 bytes                                                                                        |
| Transport          | URL **fragment** (`/invite#token`); page reads it, `history.replaceState` strips it, POSTs it in the **request body** |
| Store at rest      | SHA-256(token) in `invitations.token_hash` (UNIQUE)                                                                   |
| Validate           | SHA-256(candidate) → indexed lookup                                                                                   |
| Replay protection  | Atomic single-use transition on `accepted_at`                                                                         |
| Expiry             | `expires_at > unixepoch()`                                                                                            |
| Exchange / cleanup | On success, invite consumed and a normal session issued; invite page not cached                                       |

**Leakage guards:** `Referrer-Policy: no-referrer`; `Cache-Control: no-store`; token redacted at **every** logging layer (app tracing, reverse-proxy/access logs, CDN/LB logs); POST-only redemption with token in body; rate-limited redemption.

> Fragment + `history.replaceState` + exchange reduces exposure but does not eliminate it (client script/extension can read `location.hash`). Primary protections: 7-day TTL, atomic single-use, rate limiting, immediate session exchange.

### 8.2 Lifecycle States

| State        | Condition                                           | Meaning              |
| ------------ | --------------------------------------------------- | -------------------- |
| **Pending**  | `accepted_at IS NULL AND expires_at > unixepoch()`  | Valid, redeemable    |
| **Accepted** | `accepted_at IS NOT NULL`                           | Used; token dead     |
| **Expired**  | `accepted_at IS NULL AND expires_at <= unixepoch()` | No longer redeemable |
| **Revoked**  | Row deleted                                         | Admin cancelled      |

### 8.3 Invite Creation (Admin)

```
Admin authenticated (opaque session + project permission check)
        ↓
Admin supplies: email (ASCII, canonicalized), project_id, role
        ↓
Generate CSPRNG token (32 bytes)
        ↓
BEGIN IMMEDIATE:
   DELETE FROM invitations
   WHERE project_id = ? AND email = ? COLLATE NOCASE
     AND accepted_at IS NULL AND expires_at <= unixepoch();
   INSERT INTO invitations (project_id, email, role, token_hash, expires_at, created_at)
      expires_at = now + 7 days (epoch i64)
COMMIT
        ↓
Deliver raw token as fragment link (/invite#token) — admin-copied in v1; email optional
        ↓
Audit event invite.create (allowed/denied)
```

**Expired-invite re-invite fix:** delete expired unaccepted rows for `(project_id, email)` inside the transaction so the partial unique index doesn't block a re-invite before the 300 s cleanup tick.

**TTL:** Invitation TTL = **7 days**, fixed.

### 8.4 Invitation Acceptance (Invitee) — Single Transaction

```
Invitee opens /invite#token (page strips fragment, POSTs token in body)
        ↓
Rate-limit check; Origin check (exact configured Origin, §9.6); CORS policy (§10.4)
        ↓
SHA-256(token) → indexed lookup on invitations.token_hash
        ↓
Check: row exists, accepted_at IS NULL, expires_at > unixepoch()
        ↓
[Branch A: new user]                     [Branch B: existing user]
Collect ASCII username + set password     Verify signed-in session_user.email
(Argon2id, try_acquire_owned,             equals canonical invite email
spawn_blocking — BEFORE transaction)      (hijack guard); no re-login
        ↓                                         ↓
        └──────────────┬──────────────────────────┘
                       ↓
BEGIN IMMEDIATE — ALL in ONE transaction:
   UPDATE invitations SET accepted_at = ?
   WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > unixepoch();
   (require rows_affected == 1)
   Branch A: INSERT INTO users (email, username, password_hash, ...)
   Branch B: reuse existing user
   INSERT INTO project_members (project_id, user_id, role)
      ON CONFLICT(project_id, user_id) DO NOTHING   -- idempotent; or 409
   audit event invite.accept (allowed/denied)
COMMIT   -- all or nothing
                       ↓
Branch A: log in normally (opaque session created)
Branch B: already signed in — no re-login
```

**Must-fix details:**

- Argon2id **before** `BEGIN IMMEDIATE`.
- `rows_affected == 1` prevents replay under race.
- Single transaction: invite update + user creation + membership insert commit/roll back together.
- Branch B hijack guard: canonical email match before attaching membership.
- Branch B: no re-login.
- Branch B existing membership: `ON CONFLICT DO NOTHING` or 409.
- Branch A: collect ASCII `username`.

### 8.5 Revocation

| Action                               | Mechanism                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| Revoke pending invitation            | `DELETE FROM invitations WHERE id = ?` + audit                                             |
| Revoke all pending for email/project | `DELETE FROM invitations WHERE email = ? AND project_id = ?` + audit                       |
| Remove access after acceptance       | `DELETE FROM project_members ...` (subject to §6.6.1) + optionally revoke sessions + audit |

### 8.6 Cleanup

Existing 300 s maintenance tick in `main.rs`:

```sql
DELETE FROM invitations WHERE accepted_at IS NOT NULL OR expires_at <= unixepoch();
```

### 8.7 Invitation Security Controls

| Threat                                 | Protection                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Invitation replay                      | Atomic single-use `accepted_at` + partial unique pending index                                                        |
| Link guessing                          | CSPRNG 32-byte token                                                                                                  |
| Database leak                          | SHA-256 token hash                                                                                                    |
| Link interception                      | HTTPS; fragment + POST body                                                                                           |
| Link leakage via referrer/logs/history | `Referrer-Policy: no-referrer`; `Cache-Control: no-store`; redaction at every log layer; fragment stripped; POST-only |
| Expired link reuse                     | `expires_at > unixepoch()`                                                                                            |
| Cross-project abuse                    | Scoped to `project_id`; backend enforces permissions                                                                  |
| Unauthorized invite creation           | Admin session + project permission check                                                                              |
| Token fixation                         | New token per invitation; not reused as session                                                                       |
| Brute-force redemption                 | Rate limiting                                                                                                         |
| Duplicate pending invites              | Partial unique index                                                                                                  |
| Account hijack via leaked link         | Branch B canonical-email match                                                                                        |
| Partial acceptance state               | Single `BEGIN IMMEDIATE` transaction                                                                                  |

---

## 9. Sessions

### 9.1 Crypto Separation

| Operation              | Algorithm                       | Resource Usage          | Frequency                      |
| ---------------------- | ------------------------------- | ----------------------- | ------------------------------ |
| Hash password          | Argon2id                        | Intentionally expensive | Registration / password change |
| Verify password        | Argon2id                        | Intentionally expensive | Login                          |
| Generate session token | CSPRNG (`getrandom`)            | Very low                | Login                          |
| Hash session token     | SHA-256 (`sha2`)                | Very low                | Login                          |
| Validate session token | SHA-256 + indexed SQLite lookup | Very low crypto cost    | Every authenticated request    |

**Argon2id must never hash session tokens.**

### 9.2 Login Flow, Uniform Failure, and Uniform Timing

```
Email (canonicalized) + Password
        ↓
Rate limit check (IP + email; bounded limiter §10.2)
        ↓
Branch on account lookup:
  - active account       → Argon2id verify against stored hash
  - disabled account     → Argon2id verify against stored hash; IGNORE result
  - unknown email        → dummy Argon2id verify with current params
        ↓
Return the SAME status and message for all failure modes
        ↓
On success: generate CSPRNG token, store SHA-256, set Secure+HttpOnly+SameSite=Lax cookie
```

**Uniform timing (must-fix):**

- **Disabled accounts** run the real Argon2id verify (result ignored) — not a short-circuit.
- **Unknown emails** run the dummy hash.
- Both paths are **rate-limited before verification**.
- Same status/message for unknown email, wrong password, disabled account.

### 9.3 Authenticated Request Flow

```
Read cookie → SHA-256(token) → indexed lookup (read pool, read_only=true)
→ check expiry + users.is_active → check project permissions (project_members or is_superadmin)
→ process request
```

```sql
SELECT s.user_id, u.is_active, u.is_superadmin
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ? AND s.expires_at > unixepoch();
```

### 9.4 Lifecycle Operations

| Operation               | Mechanism                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logout (current device) | `DELETE FROM sessions WHERE token_hash = ?` + clear cookie + audit                                                                                  |
| Logout (all devices)    | `DELETE FROM sessions WHERE user_id = ?` + audit                                                                                                    |
| Admin disables user     | `UPDATE users SET is_active = 0` **and `DELETE FROM sessions WHERE user_id = ?`** in the same `BEGIN IMMEDIATE` (with §6.2 + §6.6.1 guards) + audit |
| Re-enable user          | Explicit admin action; sessions were deleted and are not restored; fresh login required; memberships reviewed                                       |
| Password change         | Revoke all sessions in the same transaction (§6.5)                                                                                                  |
| Session fixation        | New token after login                                                                                                                               |
| Session writes          | Login / logout / revocation only                                                                                                                    |
| Session expiry          | Fixed expiry, no sliding                                                                                                                            |

### 9.5 Session Cleanup

Existing 300 s maintenance tick:

```sql
DELETE FROM sessions WHERE expires_at <= unixepoch();
```

### 9.6 Origin Validation and CSRF (all mutations)

**Policy:** Every cookie-authenticated state-changing endpoint — `POST /api/*`, login, logout, `/invite` redemption, password change — validates `Origin` against the **exact configured origin**. Unexpected origins rejected. Missing `Origin` rejected per an explicit documented policy (reject by default; allow only documented non-browser clients).

`SameSite=Lax` is **not** a same-origin guarantee; it is used **together with** Origin validation, not instead of it.

### 9.7 Session Security Controls

| Threat                     | Protection                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| CSRF                       | `SameSite=Lax` + exact-Origin on all cookie-authenticated mutations (incl. login, `/invite`)                 |
| CORS abuse                 | Deny cross-origin by default; exact trusted origins only; never wildcard + credentials (§10.4)               |
| Session token guessing     | CSPRNG tokens                                                                                                |
| Database leak              | SHA-256 token hashes                                                                                         |
| XSS stealing cookies       | HttpOnly cookies                                                                                             |
| Network interception       | HTTPS + Secure cookies (`Secure` env-configurable, default `true`)                                           |
| Brute-force login          | Rate limiting keyed by IP **and** email; bounded limiter                                                     |
| Account enumeration        | Uniform status/message + **uniform timing** (disabled account runs real Argon2id; unknown runs dummy) (§9.2) |
| Session fixation           | New token after login                                                                                        |
| Stolen session             | Server-side revocation                                                                                       |
| Sessions surviving disable | Sessions deleted atomically on disable (§6.4)                                                                |
| Cross-project data access  | Backend-enforced project permissions; superadmin flag                                                        |

_HttpOnly mitigates but does not eliminate XSS consequences — output encoding and browser security controls remain required._

### 9.8 Explicitly Avoided

Redis, distributed session management, refresh-token infrastructure, JWT revocation lists, in-memory session caches, per-request session timestamp updates, complex authentication frameworks.

---

## 10. Concurrency

### 10.1 SQLite Read/Write Strategy

| Measure                         | Implementation                                                             | Why                                     |
| ------------------------------- | -------------------------------------------------------------------------- | --------------------------------------- |
| **Separate read/write pools**   | Write pool `max_connections=1`; read pool `max_connections=2–3`            | Converts `SQLITE_BUSY` into queue waits |
| **Read pool `read_only(true)`** | `SqliteConnectOptions::read_only(true)`                                    | Reads can never acquire a write lock    |
| **`PRAGMA foreign_keys=ON`**    | On **every** writer and reader connection                                  | Cascades/restricts actually run         |
| **`BEGIN IMMEDIATE`**           | All write transactions via `pool.begin_with("BEGIN IMMEDIATE")` (sqlx 0.8) | Write lock at start; no upgrade failure |
| **Short transactions**          | Only `INSERT`/`DELETE`/atomic `UPDATE` wrapped                             | Minimal lock hold                       |
| **PRAGMAs per connection**      | WAL, `busy_timeout`, `synchronous`, `foreign_keys`                         | Per-connection initialization           |

**Memory budget:** each connection uses `cache_size = -2000` (~2 MB). Writer(1) + reader(2–3) adds ~2–4 MB — budget inside 80 MB.

**Remaining constraint:** multi-process access serializes at OS level; `busy_timeout` fallback. Avoid multi-process concurrent writes.

### 10.2 Argon2id Memory/Queue Guard and Bounded Rate Limiting

**Memory:** `Semaphore::new(1)` — one concurrent hash (~19 MiB peak).
**Queue:** `try_acquire_owned()` with short timeout; `503`/`429` if busy.
**Permit leak fix:** move the `OwnedSemaphorePermit` into the `spawn_blocking` closure so client disconnect cannot release the permit while Argon2id runs.
**`spawn_blocking` required** (Tokio `current_thread`).

**Rate limiting:**

- **Bound and expire limiter state** (LRU/TTL) — keys are attacker-controlled.
- **Trust forwarded client IPs only from explicitly configured proxies**; otherwise direct peer address.
- **Limit request/body size.**
- Apply limits **before password hashing** and to **invitation redemption**.
- `tower_governor` or a small bounded in-memory map.

### 10.3 Initial Configuration

| Component                      | Initial Choice                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| Authentication                 | Opaque sessions                                                                                |
| Session storage                | SQLite                                                                                         |
| Session lookup                 | Indexed query on `token_hash` (UNIQUE)                                                         |
| Session caching                | None                                                                                           |
| SQLite connections             | Write pool = 1, read pool = 2–3 (`read_only`); `PRAGMA foreign_keys=ON` on all                 |
| Concurrent password operations | 1 (`Semaphore::new(1)` + `try_acquire_owned()` + permit moved into `spawn_blocking`)           |
| Password hashing               | Argon2id on `spawn_blocking` worker                                                            |
| Session writes                 | Login / logout / revocation only                                                               |
| Invitation writes              | Create / accept / revoke only                                                                  |
| Admin mutations                | Guarded by atomic `BEGIN IMMEDIATE` (last-superadmin, last-active-owner)                       |
| Cleanup                        | Existing 300 s maintenance tick                                                                |
| Session cookie                 | Secure + HttpOnly + SameSite=Lax                                                               |
| CSRF / Origin                  | Exact-Origin on **all** cookie-authenticated mutations incl. login and `/invite`               |
| CORS                           | Deny cross-origin by default; exact trusted origins only; never wildcard + credentials (§10.4) |
| Rate limiting                  | Bounded/expiring; proxy-trust policy; body-size limits; before hashing and on redemption       |
| Audit                          | Successful and denied admin actions recorded; secrets excluded; access-controlled              |
| SQLite mode                    | WAL + busy timeout + `foreign_keys=ON` + `BEGIN IMMEDIATE`                                     |
| Performance validation         | Container-level load testing                                                                   |

**Rust crates (lean set):** `getrandom`, `sha2`, `argon2`, `base64` or hex, `axum-extra` or direct cookie headers, existing `sqlx` and `axum`, `tower_governor` (or small bounded limiter), `tower-http` (CORS + headers).

### 10.4 CORS Policy (must-fix)

- **Deny cross-origin by default.** The app is same-origin (embedded frontend); no CORS headers unless explicitly required.
- If a separate frontend requires CORS, allow **only explicitly configured exact origins**; **never** combine `Access-Control-Allow-Credentials: true` with a wildcard origin.
- Keep the **Origin check as a separate CSRF control** (§9.6) — CORS is not CSRF protection.
- Document the allowed-origin list in config; reject unknown origins at the middleware layer.

### 10.5 Frontend Migration & `ADMIN_SECRET` Retirement

Frontend files using `localStorage` + `x-admin-secret` (`frontend/src/lib/api.ts`, `hooks/useAdminSecret.ts`, `components/AccessGate.tsx`) are replaced by `/login`, `/invite#token`, cookie auth (`POST /api/auth/login`, `/logout`, `/me`), and `AccessGate` checking `/api/auth/me`.

- **`ADMIN_SECRET` retirement:** remove from `config.rs`/`.env` after cutover; `backend/tests/api.rs` needs a session-cookie helper.
- **Keep `/ingest` (`x-app-key`) untouched.**
- **Invite page client behavior:** read `location.hash`, immediately `history.replaceState` to strip it, POST the token in the body; `Cache-Control: no-store`; `Referrer-Policy: no-referrer`.

### 10.6 Capacity Validation Plan

Benchmark the **actual deployed container**: 80 MB, 0.5 CPU, SQLite on persistent volume, opaque sessions, write pool = 1 / read pool = 2–3, semaphore(1) with `try_acquire_owned()`.

| Test                                             | What to Measure                                          |
| ------------------------------------------------ | -------------------------------------------------------- |
| 100 existing sessions                            | Idle memory                                              |
| 10 / 25 / 50 concurrent readers                  | Latency and memory                                       |
| Concurrent ticket updates                        | SQLite write contention                                  |
| Concurrent login attempts                        | Argon2id memory/CPU, `503`/`429` behavior                |
| Client disconnect mid-login                      | Permit held until hash completes                         |
| Concurrent superadmin disable/delete             | ≥1 active superadmin remains                             |
| Concurrent owner removal/demotion                | ≥1 active owner per project                              |
| **User disable/delete where user owns projects** | **Guard leaves ≥1 active owner per project; 409 if not** |
| **Disable then re-enable**                       | **Old sessions invalid; fresh login required**           |
| Ingest while reading tickets                     | Intake reliability                                       |
| Logout during active requests                    | Revocation behavior                                      |
| Concurrent invitation redemption                 | Exactly one acceptance                                   |
| Re-invite after expiry before cleanup tick       | Delete-then-insert succeeds                              |
| Spoofed `X-Forwarded-For`                        | IP limits not bypassed                                   |
| Unknown-email vs disabled-account login timing   | Uniform response time under rate limiting                |
| Cross-origin credentialed request                | Rejected by CORS policy                                  |

**Success criteria:** peak memory < 80 MB; no OOM kills; no unexpected SQLite busy errors; acceptable p95; no lost submissions; login rate-limited; logout/disable reliably blocks access (including after re-enable); concurrent redemption accepts exactly one; re-invite after expiry succeeds; admin lockout impossible under concurrency; ownerless project impossible under concurrency; IP limits not bypassable; uniform login timing.

**Expected finding:** SQLite session storage is unlikely to be the limiting factor. Password hashing, concurrent request processing, SQLite query behaviour, and container memory are the real bottlenecks.

---

## 11. Risk Register

| Risk                                                 | Live With?           | Mitigation                                                                                                               | Cost          |
| ---------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------- |
| SQLite write contention                              | **No**               | Writer pool + `BEGIN IMMEDIATE` + short transactions                                                                     | Low           |
| Missing `token_hash` index                           | **No**               | `UNIQUE` + `EXPLAIN QUERY PLAN`                                                                                          | Zero          |
| Raw tokens in DB                                     | **No**               | SHA-256 before storage                                                                                                   | Extremely low |
| Table bloat                                          | **No**               | 300 s tick                                                                                                               | Zero          |
| Argon2id memory spike                                | **No**               | `Semaphore::new(1)` + `try_acquire_owned()` + `spawn_blocking`                                                           | Low           |
| Argon2id queue pileup                                | **No**               | `try_acquire_owned()` → `503`/`429` + limiter                                                                            | Low           |
| Permit leak on disconnect                            | **No**               | `OwnedSemaphorePermit` moved into `spawn_blocking`                                                                       | Zero          |
| Expired invite blocks re-invite                      | **No**               | Delete expired rows in transaction before insert                                                                         | Zero          |
| Invitation replay                                    | **No**               | Atomic `accepted_at` + `rows_affected == 1`                                                                              | Zero          |
| Partial acceptance state                             | **No**               | Single `BEGIN IMMEDIATE`                                                                                                 | Zero          |
| Existing-user invite hijack                          | **No**               | Branch B canonical-email match                                                                                           | Zero          |
| Branch A missing username                            | **No**               | Collect ASCII username at acceptance                                                                                     | Zero          |
| Last-superadmin lockout (concurrency)                | **No**               | Atomic `BEGIN IMMEDIATE` guard                                                                                           | Zero          |
| Last-owner lockout (membership ops)                  | **No**               | Atomic owner-count guard                                                                                                 | Zero          |
| **Last-owner lockout via user disable/delete**       | **No**               | **Guard user disable/delete across every affected project in the same transaction; count ACTIVE owners (§6.4, §6.6.1)**  | Zero          |
| **Sessions surviving disable/re-enable**             | **No**               | **Delete all user sessions atomically on disable; re-enable = fresh login (§6.4)**                                       | Zero          |
| Invite token leakage (logs/history/cache)            | **No**               | Fragment + `history.replaceState` + `no-store` + `no-referrer` + redaction + POST body                                   | Low           |
| Origin missing on invite redemption                  | **No**               | Exact-Origin on all cookie mutations incl. `/invite`, login                                                              | Zero          |
| **Permissive CORS exposing authenticated responses** | **No**               | **Deny cross-origin by default; exact trusted origins; never wildcard + credentials (§10.4)**                            | Zero          |
| Foreign keys silently off                            | **No**               | `PRAGMA foreign_keys=ON` on every connection                                                                             | Zero          |
| Unbounded limiter / IP spoofing                      | **No**               | Bounded/expiring state; proxy-trust policy; body-size limits                                                             | Low           |
| Non-ASCII email/username folding                     | **No**               | ASCII-only email and username; explicit canonicalization policy                                                          | Zero          |
| **Disabled-account timing enumeration**              | **No**               | **Run real Argon2id for disabled accounts; dummy for unknown; same response; rate-limit before verify (§9.2)**           | Low           |
| **No audit trail**                                   | **No**               | **`audit_events` table; record successful and denied admin actions; exclude secrets; access-controlled retention (§12)** | Low           |
| **Compliance jurisdiction undetermined**             | **Yes (policy gap)** | Audit records provided; no compliance claim until jurisdiction and rules are known                                       | —             |

**Only true constraint:** SQLite allows one writer at a time; writes are low-frequency and serialize into brief queue waits.

---

## 12. Audit Events and Retention (must-fix)

**Record** successful **and denied** administrative actions, in the same transaction as the mutation where possible:

| Action                                            | Recorded fields                                            |
| ------------------------------------------------- | ---------------------------------------------------------- |
| `user.disable`, `user.enable`, `user.delete`      | ts, actor_user_id, target_user_id, outcome, request_id     |
| `user.superadmin.grant`, `user.superadmin.revoke` | ts, actor, target, outcome, request_id                     |
| `role.change`, `member.remove`                    | ts, actor, target_user_id, project_id, outcome, request_id |
| `invite.create`, `invite.revoke`, `invite.accept` | ts, actor, project_id, outcome, request_id                 |
| `session.revoke` (single/all)                     | ts, actor, target_user_id, outcome, request_id             |
| `login.success`, `login.failure`                  | ts, actor/target, outcome, request_id (no password/token)  |

**Exclusions:** never store passwords, raw or hashed tokens, session identifiers, or invite raw tokens in `audit_events`. `detail` is structured JSON with non-secret context.

**Access and retention:**

- Audit access restricted to superadmins (and a dedicated read-only role if added later).
- Retention/deletion rules defined by deployment requirements; a default of **90 days** is a reasonable starting point and is configurable.
- Cleanup of old audit rows handled by the existing 300 s maintenance tick (or a daily job).
- **Compliance caveat:** audit records are provided, but a compliance claim (e.g., SOC 2, GDPR, HIPAA) requires the deployment jurisdiction and applicable rules to be determined first — this document does **not** assert compliance.

---

## 13. Decided Parameters

| Item                            | Decision                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Role model                      | `owner` / `editor` / `viewer`                                                                               |
| Login identifier                | Email only; `username` display-only, ASCII                                                                  |
| Email/username canonicalization | ASCII-only; explicit canonicalization before storage/comparison                                             |
| Session TTL                     | 7 days absolute, no sliding                                                                                 |
| Invitation TTL                  | 7 days                                                                                                      |
| Argon2id params                 | Start `m=19456 KiB, t=2, p=1`; benchmark in container; fallback `m=12288, t=3, p=1`                         |
| Disable semantics               | Sessions deleted atomically; re-enable requires fresh login                                                 |
| Owner invariant                 | Every project has ≥1 **active** owner; enforced on membership ops, role demotion, user disable, user delete |
| Superadmin invariant            | ≥1 active superadmin; atomic guard                                                                          |
| CORS                            | Deny cross-origin by default; exact trusted origins only                                                    |
| Audit                           | Successful + denied admin actions; secrets excluded; 90-day default retention (configurable)                |
| Compliance                      | Not claimed; jurisdiction to be determined                                                                  |

**Still to be measured:** actual maximum concurrent-user count — pending the §10.6 benchmark.

---

## 14. Architectural Decision (One Line)

> **Adopt SQLite-backed opaque sessions and opaque invitations with SHA-256 token hashes, UNIQUE indexed lookups, a single-connection writer pool with `BEGIN IMMEDIATE`, a read-only 2–3 connection read pool with `PRAGMA foreign_keys=ON`, a semaphore limiting Argon2id to one concurrent operation with `try_acquire_owned()` permits moved into `spawn_blocking` and `503`/`429` on saturation, atomic single-use invitation acceptance with Branch B email-match hijack guard and expired-invite delete-then-insert, mandatory atomic session revocation on disable with re-enable requiring fresh login, atomic last-active-superadmin and last-active-project-owner guards applied across membership ops and user disable/delete, uniform login timing for unknown and disabled accounts, exact-Origin CSRF checks on all cookie-authenticated mutations with a default-deny CORS policy, bounded rate limiting with proxy-trust and body-size limits, ASCII-only email/username canonicalization, fragment-based invite tokens with exchange/cleanup and redaction at every log layer, and an access-controlled audit trail of successful and denied admin actions — delivering immediate revocation, per-device and all-device logout, replay-proof invitations, backend-enforced per-project roles, global administration, and auditable administration within 80 MB / 0.5 CPU, with capacity validated by container-level load testing rather than assumed.**
