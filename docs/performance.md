# Sibita Performance Benchmark Findings

Measured on **2026-12-26** with the production single-binary release build (`opt-level = "z"`, `lto = true`, `codegen-units = 1`, `strip = true`, `panic = "abort"`) embedding the React SPA inside the Rust binary.

- **Docker Engine:** `29.10.1` (`gcr.io/distroless/static-debian12`, static musl binary)
- **Seeded dataset per run:** `1,000` users, `50` projects, `1,931` memberships (`owner`/`editor`/`viewer`), `5,000` issues (project #1 `FitTrack` has `120` members)
- **Workload:** Expanded usage via [`scripts/loadtest.mjs`](../scripts/loadtest.mjs) with `200` distinct pre-seeded session actors (`60` owners, `100` editors, `40` viewers; `10` dedicated actors rotating passwords):
  - `list_tickets` (20%), `ticket_details` (10%), `create_ticket` (14%), `update_status`/priority/labels (14%), `edit_issue` title/description (6%), `assign_user`/unassign (8%), `add_comment` (8%), `edit_comment` (3%), `log_work` (4%), `toggle_vote` (4%), `toggle_watch` (3%), `delete_ticket` (4%), `change_password` (2% on dedicated actors).
  - `DISCORD_WEBHOOK_URL=""` set explicitly inside containers so benchmarks never trigger external webhooks or queue-full warning spam.

---

## 1. Artifact & Footprint

| Artifact | Size |
| --- | ---: |
| Docker image (`sibita-bench:latest`, distroless static) | **14.8 MB** (`3.69 MB` compressed) |
| Native macOS release binary (`sibita` + embedded React `dist/`) | **4.6 MB** |
| Seed binary (`seed`) | **1.4 MB** |
| Fresh seeded SQLite DB (`1,000` users, `50` projects, `5,000` issues) | **2.1 MB** |
| SQLite DB after 60s native 200-VU run (`~14.9k` issues + `10.6k` comments) | **6.8 MB** + `4.0 MB` WAL |

---

## 2. Docker Cgroup Quota Results (Expanded Workload)

All containers ran with `--memory-swap=<MEM>` (swap disabled) to test true hard memory limits.

| Scenario | Idle RAM | Avg RAM | Peak RAM | OOMKilled | Avg CPU | Peak CPU | Total Reqs | RPS | Net Err | HTTP `500` | Logs |
| --- | ---: | ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`128m` / `1 CPU` / `200 VUs` / `60s`** | `2.50 MiB` | `14.58 MiB` | **`16.33 MiB`** | `false` | `99.1%` | `101.4%` | `44,430` | **`735.8`** | `8` | **`0`** | `0` |
| **`64m` / `0.5 CPU` / `200 VUs` / `60s`** | `2.09 MiB` | `15.92 MiB` | **`32.75 MiB`** | `false` | `49.8%` | `51.5%` | `22,725` | **`374.7`** | `0` | **`0`** | `0` |
| **`128m` / `1 CPU` / `400 VUs` / `30s`** | `2.27 MiB` | `22.21 MiB` | **`38.97 MiB`** | `false` | `98.8%` | `99.7%` | `26,039` | **`852.5`** | `215` | **`0`** | `6` |

### Status Code Breakdown

| Scenario | `200` | `201` | `204` | `401` | `404` | `503` | `5xx` (other) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128m` / `1 CPU` / `200 VUs` / `60s` | 29,632 | 13,743 | 522 | 0 | 516 | 9 | **0** |
| `64m` / `0.5 CPU` / `200 VUs` / `60s` | 15,152 | 7,155 | 280 | 0 | 136 | 2 | **0** |
| `128m` / `1 CPU` / `400 VUs` / `30s` | 17,473 | 7,999 | 248 | 26 | 76 | 2 | **0** |

- **`404`**: expected race when an owner VU deletes a newly created issue while another VU updates/comments/reads it.
- **`503`**: expected backpressure from `Semaphore::new(1)` guarding ~19 MiB Argon2id password hash/verify operations.
- **`401` (400-VU run only)**: secondary VUs (`vuIndex >= 200`) shared the same actor slots as password-churn VUs (`vuIndex < 10`); when the primary VU changed password, all sessions for that user were revoked immediately as designed.
- **`net_err` (8 at 200 VUs, 215 at 400 VUs)**: transient socket drops through Docker Desktop's localhost port-forward proxy under instantaneous zero-ramp-up bursts (`0` errors on the `64m`/`0.5 CPU` run).

---

## 3. Per-Action Latency Across Docker Scenarios (ms)

### `128m` / `1 CPU` / `200 VUs` / `60s` (`735.8 req/s`)

| Action | Count | OK | Err | p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `list_tickets` | 10,941 | 10,941 | 0 | 94.1 | 173.7 | 218.8 | 318.6 |
| `ticket_details` | 4,509 | 4,413 | 96 | **344.9** | **568.4** | **655.9** | **808.6** |
| `create_ticket` | 5,057 | 5,057 | 0 | **208.4** | **352.4** | **428.5** | **573.8** |
| `update_status` | 4,890 | 4,759 | 131 | 122.6 | 231.0 | 315.0 | 365.9 |
| `edit_issue` | 2,128 | 2,085 | 43 | 91.3 | 164.1 | 209.0 | 282.0 |
| `assign_user` | 2,825 | 2,747 | 78 | 112.2 | 222.1 | 302.1 | 370.3 |
| `add_comment` | 7,353 | 7,271 | 82 | 122.4 | 229.6 | 299.0 | 389.7 |
| `edit_comment` | 1,237 | 1,233 | 4 | 122.4 | 225.1 | 285.9 | 390.4 |
| `log_work` | 1,450 | 1,415 | 35 | 122.7 | 228.1 | 327.5 | 348.9 |
| `toggle_vote` | 2,060 | 2,024 | 36 | 91.9 | 166.5 | 234.2 | 323.3 |
| `toggle_watch` | 1,399 | 1,380 | 19 | 91.8 | 170.1 | 216.4 | 325.8 |
| `delete_ticket` | 472 | 472 | 0 | 93.6 | 167.1 | 214.2 | 238.7 |
| `change_password` | 54 | 50 | 4 | 133.4 | 226.5 | 262.7 | 262.7 |
| `login` | 55 | 50 | 5 | 124.8 | 216.5 | 279.8 | 279.8 |

### `64m` / `0.5 CPU` / `200 VUs` / `60s` (`374.7 req/s`)

| Action | Count | OK | Err | p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `list_tickets` | 5,598 | 5,598 | 0 | 255.6 | 399.0 | 454.2 | 550.3 |
| `ticket_details` | 2,231 | 2,197 | 34 | **1,023.7** | **1,327.0** | **1,423.3** | **1,549.2** |
| `create_ticket` | 2,512 | 2,512 | 0 | **583.6** | **803.2** | **926.0** | **1,017.5** |
| `update_status` | 2,575 | 2,548 | 27 | 337.9 | 525.6 | 605.1 | 718.9 |
| `edit_issue` | 1,085 | 1,074 | 11 | 257.0 | 405.6 | 464.8 | 1,242.4 |
| `assign_user` | 1,385 | 1,371 | 14 | 323.1 | 495.2 | 593.6 | 689.9 |
| `add_comment` | 3,886 | 3,866 | 20 | 341.8 | 528.6 | 612.9 | 706.7 |
| `edit_comment` | 599 | 597 | 2 | 342.3 | 528.1 | 619.3 | 687.0 |
| `log_work` | 788 | 777 | 11 | 338.4 | 525.8 | 666.4 | 1,324.0 |
| `toggle_vote` | 1,075 | 1,064 | 11 | 248.9 | 397.7 | 482.0 | 535.3 |
| `toggle_watch` | 686 | 680 | 6 | 258.5 | 399.7 | 444.5 | 491.6 |
| `delete_ticket` | 256 | 256 | 0 | 260.2 | 398.1 | 472.8 | 550.4 |
| `change_password` | 24 | 24 | 0 | 326.3 | 472.7 | 528.8 | 528.8 |
| `login` | 25 | 23 | 2 | 306.4 | 399.3 | 400.1 | 400.1 |

### `128m` / `1 CPU` / `400 VUs` / `30s` (`852.5 req/s`)

| Action | Count | OK | Err | p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `list_tickets` | 6,518 | 6,487 | 31 | 215.4 | 296.5 | 330.6 | 373.1 |
| `ticket_details` | 2,568 | 2,539 | 29 | **835.8** | **1,030.6** | **1,076.5** | **1,148.1** |
| `create_ticket` | 2,808 | 2,776 | 32 | **474.4** | **632.0** | **671.4** | **1,549.6** |
| `update_status` | 2,898 | 2,847 | 51 | 285.3 | 404.7 | 458.6 | 1,335.2 |
| `edit_issue` | 1,286 | 1,262 | 24 | 214.5 | 304.2 | 345.4 | 1,235.5 |
| `assign_user` | 1,606 | 1,577 | 29 | 263.7 | 388.3 | 438.7 | 1,336.9 |
| `add_comment` | 4,411 | 4,346 | 65 | 284.9 | 405.5 | 461.8 | 538.8 |
| `edit_comment` | 670 | 669 | 1 | 294.2 | 405.7 | 452.6 | 495.9 |
| `log_work` | 901 | 877 | 24 | 278.3 | 398.1 | 460.5 | 534.5 |
| `toggle_vote` | 1,284 | 1,268 | 16 | 216.3 | 295.2 | 317.2 | 362.1 |
| `toggle_watch` | 817 | 808 | 9 | 214.2 | 293.8 | 347.7 | 403.8 |
| `delete_ticket` | 232 | 232 | 0 | 216.8 | 285.0 | 311.1 | 340.2 |
| `change_password` | 16 | 16 | 0 | 207.7 | 242.2 | 242.2 | 242.2 |
| `login` | 24 | 16 | 8 | 138.9 | 267.8 | 284.5 | 284.5 |

### Baseline Reference: Native macOS Release Binary (no cgroup cap, earlier shorter mix)

- `200 VUs` / `60.25s`: **`1,232.9 req/s`** (`74,279` reqs), idle `27.95 MB`, avg `45.34 MB`, peak **`47.53 MB`**, avg CPU `179.8%` (~1.8 cores), `0` HTTP `500`s.
- *(Had `10,449` `WARN dropping discord notification` log lines because `../.env` wasn't overridden.)*

---

## 4. Key Findings & Recommendations

1. **Production sizing:** Sibita fits comfortably in **`64 MiB` / `0.5 CPU`** for 200 concurrent active users (`32.75 MiB` peak, zero OOMs, `375 req/s`). **`128 MiB` / `1 CPU`** gives generous headroom up to **400 VUs** (`38.97 MiB` peak, `852 req/s`, `0` OOMs).
2. **CPU scaling is linear:** Doubling `0.5 → 1.0` CPU increased throughput `374.7 → 735.8 req/s` (**1.96×**) and cut median latency ~2.7× across every endpoint.
3. **#1 bottleneck: `GET /api/tickets/{id}/details`** (3.5–4× slower than every other read endpoint in all 4 runs):
   - Runs ~10 sequential SQLite queries per request on `read_db` (`max=2`), and `comments`/`work_logs` have no `LIMIT`.
   - **Recommended fix:** Cap `comments` and `work_logs` queries (e.g. `LIMIT 50`), fold the 4 vote/watch `COUNT`/`EXISTS` queries into a single scalar-subquery `SELECT`, and consider `read_db` `max_connections = 4` when CPU ≥ 1 core.
4. **#2 bottleneck: `POST /api/tickets` (`create_ticket`)** (~2.2× slower than `update_status`/`list_tickets`):
   - Runs `resolve_project_and_kind`, `default_status_for_project`, `INSERT` on `write_db`, then re-queries the joined `Ticket` row on `read_db`.
   - **Recommended fix:** Construct the returned `Ticket` inside the same flow (or add a single `INSERT ... RETURNING` / reuse resolved names) to eliminate extra round trips.
5. **Auth & Argon2id guard verified under real Linux cgroups:**
   - Peak memory during concurrent password rotation + 400 VUs topped out at **`38.97 MiB`** (`30%` of `128 MiB`), with clean `503` backpressure instead of OOM crashes.
6. **Multi-binary `Dockerfile` works end-to-end:**
   - Updated [`Dockerfile`](../Dockerfile) (`rust:1-alpine`, `--bin sibita`) builds cleanly to a **`14.8 MB`** distroless image (`3.69 MB` compressed).
7. **Benchmark hygiene:**
   - Always set `DISCORD_WEBHOOK_URL=""` when load-testing (as `scripts/bench-docker.sh` does) so `../.env` never triggers external webhooks or queue-full warning spam.

---

## 5. Optimization Results (Before vs After — All 3 Docker Scenarios)

Applied optimizations:
- **`GET /api/tickets/{id}/details`**: capped `comments`, `work_logs`, and `attachments` at `LIMIT 50`; folded the 4 vote/watch `COUNT`/`EXISTS` queries into 1 scalar-subquery `SELECT`.
- **`POST /api/tickets`**: added `db::resolve_ticket_create_meta` + `INSERT ... RETURNING id, created_at` to construct the returned `Ticket` in place with zero post-write read round trip on `read_db`.
- **`read_db` pool scaling**: defaults to `2` on single-core and `4` on multi-core (`std::thread::available_parallelism()`), overridable via `READ_DB_MAX_CONNECTIONS` (`1..=8`).
- **Security headers**: added strict `Content-Security-Policy` and `X-Frame-Options: DENY` alongside `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff`.

| Scenario | Metric | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| **`128m` / `1 CPU` / `200 VUs` / `60s`** | Total requests / RPS | 44,430 / 735.8 | **46,885 / 776.7** | **+5.6%** |
| | `ticket_details` p50 / p95 / p99 (ms) | 344.9 / 568.4 / 655.9 | **264.7 / 408.7 / 469.8** | **-23% / -28% / -28%** |
| | `create_ticket` p50 / p95 / p99 (ms) | 208.4 / 352.4 / 428.5 | **171.0 / 288.4 / 357.1** | **-18% / -18% / -17%** |
| | Net err / HTTP `500` / Peak RAM | 8 / 0 / 16.33 MiB | **0 / 0 / 33.88 MiB** | `oom=false`, `logs=0` |
| **`64m` / `0.5 CPU` / `200 VUs` / `60s`** | Total requests / RPS | 22,725 / 374.7 | **23,380 / 385.4** | **+2.9%** |
| | `ticket_details` p50 / p95 / p99 (ms) | 1,023.7 / 1,327.0 / 1,423.3 | **783.0 / 1,023.1 / 1,199.6** | **-24% / -23% / -16%** |
| | `create_ticket` p50 / p95 / p99 (ms) | 583.6 / 803.2 / 926.0 | **509.9 / 725.1 / 851.5** | **-13% / -10% / -8%** |
| | Net err / HTTP `500` / Peak RAM | 0 / 0 / 32.75 MiB | **0 / 0 / 33.79 MiB** | `oom=false`, `logs=0` |
| **`128m` / `1 CPU` / `400 VUs` / `30s`** | Total requests / RPS | 26,039 / 852.5 | **26,107 / 857.2** | **+0.6%** |
| | `ticket_details` p50 / p95 / p99 (ms) | 835.8 / 1,030.6 / 1,076.5 | **673.7 / 870.3 / 1,018.2** | **-19% / -16% / -5%** |
| | `create_ticket` p50 / p95 / p99 (ms) | 474.4 / 632.0 / 671.4 | **440.0 / 590.5 / 688.0** | **-7% / -7% / +2%** |
| | Net err / HTTP `500` / Peak RAM | 215 / 0 / 38.97 MiB | **250 / 0 / 40.30 MiB** | `oom=false`, `logs=8` |

*(`128m/1 CPU/200 VUs` also recorded `200` expected `429` login rate-limit responses on the password-churn VUs; `400 VUs` recorded `53` expected `401`s on duplicate VUs sharing password-churn actor slots.)*

---

## 6. `80 MiB` Hard Memory Ceiling Ramp (`--memory=80m --memory-swap=80m --cpus=1`, 20s each)

| Concurrent VUs | Avg RAM | Peak RAM | OOMKilled | Exit | RPS | `list_tickets` p50 | `ticket_details` p50 | `create_ticket` p50 | HTTP `500` |
| --- | ---: | ---: | :---: | :---: | ---: | ---: | ---: | ---: | ---: |
| **600 VUs** | `26.68 MiB` | **`29.18 MiB`** | `false` | `0` | **`882.0`** | `377.2 ms` | `1,111.6 ms` | `716.1 ms` | **`0`** |
| **1,000 VUs** | `45.09 MiB` | **`61.90 MiB`** | `false` | `0` | **`822.4`** | `796.9 ms` | `2,349.8 ms` | `1,540.4 ms` | **`0`** |
| **1,500 VUs** | — | **`> 80 MiB`** *(66.91 sampled)* | **`true`** | **`137`** | killed | — | — | — | — |

- **Hard OOM limit at `80 MiB`:** **~1,000–1,200** continuously hammering HTTP clients (`1,000` survives at `61.9 MiB` peak; `1,500` triggers OOM kill exit `137`).
- **Practical UX limit (1 CPU):** **~200–350** continuously hammering VUs keep median latencies under `250 ms` (`~777–857 req/s`).
- **Registered users in SQLite:** effectively **100k+** (inactive users consume ~200 bytes on disk, `0` RAM).
- **Real-world human estimate:** since humans click every ~5–15s rather than every ~125ms, `200` hammering VUs corresponds to roughly **8,000–20,000 concurrent human sessions** on `80 MiB` / `1 CPU`.

---

## 7. Database Verification & Hardening Checklist

- **`PRAGMA foreign_keys = ON` verified on writer and readers** via `sqlite_foreign_keys_and_session_query_plan` in [`backend/tests/api.rs`](../backend/tests/api.rs).
- **Session lookup `EXPLAIN QUERY PLAN` verified** (no `SCAN`, pure index `SEARCH`):
  ```text
  QUERY PLAN
  |--SEARCH s USING INDEX sqlite_autoindex_sessions_1 (token_hash=?)
  `--SEARCH u USING INTEGER PRIMARY KEY (rowid=?)
  ```
- **Live HTTP security headers verified** on `/health`:
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: no-referrer`
  - `X-Content-Type-Options: nosniff`
- **Reverse-proxy & deployment checklist:**
  - Set `ALLOWED_ORIGINS` to exact frontend origin(s) (no wildcards); keep `COOKIE_SECURE=true` in production HTTPS.
  - Keep `TRUST_PROXY_HEADERS=false` unless Sibita runs strictly behind a trusted reverse proxy that **overwrites** `X-Forwarded-For` / `X-Real-IP`.
  - Redact `Cookie`, `Set-Cookie`, `Authorization`, `x-app-key`, and invitation URL fragments across app tracing, reverse-proxy access logs, and CDN/LB logs (note: raw invite tokens use `#token=...` fragments + `POST` bodies so they never appear in request lines or `Referer`).
  - Keep `HttpOnly` + `SameSite=Lax` cookies paired with CSP and React's safe rendering (`RichTextViewer` avoids `dangerouslySetInnerHTML`).
  - Always pass `DISCORD_WEBHOOK_URL=""` during benchmarks to avoid external webhook traffic and queue-full warnings.
  - Formal compliance (GDPR, SOC 2, HIPAA, etc.) depends on your deployment jurisdiction and applicable regulations — confirm requirements before making compliance claims.

---

## 8. Reproduce

```bash
# Default: --memory=128m --memory-swap=128m --cpus=1, 200 VUs, 60s
./scripts/bench-docker.sh

# Tight ultra-minimal container
MEM_LIMIT=64m CPU_LIMIT=0.5 DURATION=60 VUS=200 ./scripts/bench-docker.sh

# High-concurrency burst
MEM_LIMIT=128m CPU_LIMIT=1 DURATION=30 VUS=400 ./scripts/bench-docker.sh
```
