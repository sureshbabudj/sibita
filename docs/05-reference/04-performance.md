---
title: Performance
section: Reference
slug: reference/performance
order: 4
---

# Performance

Sibita is optimized for low memory and small deployments, not distributed throughput.

## Design Priorities

| Priority | Implementation |
| --- | --- |
| Small binary | Release size optimization and symbol stripping |
| Low idle memory | `current_thread` Tokio and limited SQLite pools |
| Fast writes | One writer pool and `BEGIN IMMEDIATE` |
| Read concurrency | Separate read-only pool |
| Password safety | One concurrent Argon2id operation |
| HTTP responsiveness | Discord delivery on a bounded background queue |

## Practical Capacity

| Dimension | Guidance |
| --- | --- |
| Memory | 80 MiB holds up to 1,000 load-test users; 128 MiB is recommended for headroom |
| CPU | 1 CPU sustains about 800 requests per second on the test workload |
| SQLite | One local persistent file |
| Horizontal scaling | Not supported against one SQLite file |

## Measured Docker Profile

Measured on 30 December 2026 in a `linux/arm64` container limited to `80 MiB` and `1 CPU` (no swap), on Docker Desktop on a Mac. Each run lasted 30 seconds against a fresh copy of the same database: 50 projects, 1,000 users, and 5,000 issues. A "user" is a concurrent load-test client that pauses 50–200 ms between requests, so users are not requests per second.

```mermaid
xychart-beta horizontal
    title "Median Throughput by Concurrent Users (req/s)"
    x-axis ["200 users", "400 users", "1000 users", "1425 users"]
    y-axis "Throughput (req/s)" 0 --> 900
    bar [804, 819, 786, 783]
```

```mermaid
xychart-beta horizontal
    title "Highest Peak Memory by Concurrent Users (MiB)"
    x-axis ["200 users", "400 users", "1000 users", "1425 users"]
    y-axis "Peak Memory (MiB)" 0 --> 90
    bar [34.25, 41.73, 63.83, 80]
```

| Users | Runs completed | Peak memory | Issue list p50 / p95 | Issue detail p50 / p95 |
| --- | --- | --- | --- | --- |
| 200 | 6 of 6 | 15–34 MiB | 82 / 139 ms | 233 / 356 ms |
| 400 | 3 of 3 | 42 MiB | 231 / 315 ms | 688 / 872 ms |
| 1,000 | 3 of 3 | 46–64 MiB | 730 / 927 ms | 2.2 / 2.6 s |
| 1,425 | **3 of 6** | up to 80 MiB | 1.1 / 1.3 s | 3.2 / 3.6 s |

Key results:

- **Throughput is CPU-bound** at about 800 req/s. More users add waiting time, not throughput.
- **1,425 users is not reliable at 80 MiB.** Three of six runs were OOM-killed. Figures for that row come from the runs that survived. The previous build behaved the same way.
- **At 128 MiB, 1,425 users completed 6 of 6 runs** (`782–809 req/s`, peak `62–80 MiB`, no network errors). Use this limit if you expect heavy bursts; `docker-compose.yml` already does.
- **Up to 1,000 users**, every run completed with no network errors and at most 8 `503` responses.
- **Responsiveness:** at 200 users most requests finish within a few hundred milliseconds. From 1,000 users, opening an issue takes seconds.

Peak memory varies between runs because a concurrent `login` or `change_password` Argon2id hash reserves about `19 MiB`. That this causes the failures at 1,425 users is a likely explanation, not a confirmed one.

The workload covers login, issue lists, details, creation, updates, comments, work logs, votes, watches, deletion, and password changes, with notifications disabled. It does not exercise public `/ingest` or search. Profiles with 64 MiB or 0.5 CPU have not been re-measured on this build.

## Search

Search scans the matching issues with SQL `LIKE`; there is no search index. Timed separately for a superadmin, who searches every project:

| Issues | Single search (p50) | 20 searches at once |
| --- | --- | --- |
| 5,000 | 2–5 ms | 16 ms |
| 50,000 | 12–21 ms | 242 ms, delaying other requests |

## Image Size

| Measure | Size |
| --- | --- |
| Compressed (`docker save \| gzip -9`) | about `3.76 MB` |
| Unpacked (`docker images`) | about `15.1 MB` |

## Rate Limiter Trade-off

Ingest, auth, and invite rate limiters use direct `governor` (`DefaultKeyedRateLimiter`, lock-free per-key `AtomicU64` CAS) wrapped in `RwLock<Arc<...>>` for zero-restart updates via `/settings`.

- Changing a rate or burst setting swaps in a fresh limiter instance and resets active per-key buckets for that limiter (accepted trade-off for rare superadmin config changes; untouched limiters are not reset).
- `retain_recent()` and `shrink_to_fit()` run on all three limiters inside the 300 s maintenance loop.

## Optimization Evidence

Recorded on an earlier build; not re-measured.

| Optimization | Result |
| --- | --- |
| Capped comments, work logs, and attachments | Reduced detail-read latency |
| Folded vote and watch counts into the detail query | Reduced sequential SQLite round trips |
| Added `INSERT ... RETURNING` ticket creation metadata | Removed the post-write joined read |
| Scaled read connections to 2 on 1 core and 4 on multicore | Improved read concurrency |

At 128 MiB and 1 CPU with 200 VUs, ticket detail p50 latency improved from 344.9 ms to 264.7 ms, and ticket creation p50 improved from 208.4 ms to 171.0 ms.

## Known Hot Paths

| Hot path | Optimization |
| --- | --- |
| Ticket details | Detail collections are capped and scalar vote/watch data is folded into one read |
| Ticket creation | Metadata is resolved and `INSERT ... RETURNING` constructs the response |
| Session lookup | Indexed token digest lookup |
| Ticket list | Indexed filters and cursor pagination |
| Password operations | Semaphore and bounded concurrency |

## Reproduction

The published figures used the same seed data and `scripts/loadtest.mjs`, with the database on a Docker volume. The bundled script runs a similar profile:

```bash
MEM_LIMIT=80m CPU_LIMIT=1 DURATION=30 VUS=200 ./scripts/bench-docker.sh

./scripts/bench-docker.sh

MEM_LIMIT=64m CPU_LIMIT=0.5 DURATION=60 VUS=200 \
  ./scripts/bench-docker.sh

MEM_LIMIT=128m CPU_LIMIT=1 DURATION=30 VUS=400 \
  ./scripts/bench-docker.sh
```
