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
| Memory | 64–128 MiB is practical for small deployments |
| CPU | 0.5–1 CPU handles a small team or moderate public intake |
| SQLite | One local persistent file |
| Horizontal scaling | Not supported against one SQLite file |

## Measured Docker Profiles

Latest run (single-binary `sibita-bench` `linux/arm64` image: `14.74 MB` unpacked / `3.49 MB` compressed, after replacing `tower_governor` with direct `governor` `0.10.4` + `RwLock<Arc<...>>` live settings and gating `Notifier::enqueue` behind an `AtomicBool`):

```mermaid
xychart-beta horizontal
    title "Throughput by Load Profile (req/s)"
    x-axis ["64M/0.5C 200VU", "128M/1C 200VU", "128M/1C 400VU", "80M/1C 1000VU", "80M/1C 1425VU", "80M/1C 1499VU (20s)", "80M/1C 1500VU (OOM)"]
    y-axis "Throughput (req/s)" 0 --> 900
    bar [368.5, 758.4, 814.3, 827.4, 810.2, 841.8, 0]
    line [368.5, 758.4, 814.3, 827.4, 810.2, 841.8, 0]
```

```mermaid
xychart-beta horizontal
    title "Peak Memory Usage by Load Profile (MiB)"
    x-axis ["64M/0.5C 200VU", "128M/1C 200VU", "128M/1C 400VU", "80M/1C 1000VU", "80M/1C 1425VU", "80M/1C 1499VU (20s)", "80M/1C 1500VU (OOM)"]
    y-axis "Peak Memory (MiB)" 0 --> 90
    bar [33.17, 33.69, 38.64, 56.23, 74.95, 77.78, 80]
```

The `1500 VU` profile is plotted at `0 req/s` because the container was OOM-killed before the run completed. Peak memory uses the highest sample for range profiles; the `1500 VU` bar is the container limit (`80 MiB`), with the last sample at `74.01 MiB`.

Key results by profile:

- **64 MiB, 0.5 CPU, 200 VUs (60s):** `logs=1`, `notifier_drops=0`, zero OOMs and zero HTTP 500s; `0` net errors / `3` `503`s.
- **128 MiB, 1 CPU, 200 VUs (60s):** `ticket_details` p50 `276.8 ms`, `create_ticket` p50 `180.8 ms`; `0` net errors / `7` `503`s; `16.70 MiB` average memory.
- **128 MiB, 1 CPU, 400 VUs (30s):** zero OOMs, CPU-bound at `100.3%`; `133` net errors / `6` `503`s; `24.21 MiB` average memory.
- **80 MiB, 1 CPU, 1,000 VUs (30s):** zero OOMs and zero HTTP 500s; `397–629` net errors / `5–8` `503`s; peak `45.42–56.23 MiB`, average `42.18–43.42 MiB`.
- **80 MiB, 1 CPU, 1,425 VUs (30s):** highest verified sustained 30s run (`OOMKilled=false`, exit `0`).
- **80 MiB, 1 CPU, 1,499 VUs (20s / 30s):** survives 20s (`1,498` hit `79.98 MiB`, average `63.11 MiB`); OOMs at 30s (`exit=137`).
- **80 MiB, 1 CPU, 1,500 VUs (30s):** OOM above `80 MiB` (`74.01 MiB` last sample); container killed (`OOMKilled=true`, exit `137`).

Notifier fix verification (`64 MiB / 0.5 CPU / 200 VUs / 60s`): `notifier_drops` fell from `~2,000` to `0` (`logs=1`, only `Sibita listening`), while throughput remained `368.5 req/s` vs the pre-integrations `385.4 req/s` baseline (showing the remaining `~4.4%` difference is not caused by notifier queue spam).

Because Argon2id reserves `~19 MiB` during a concurrent `login`/`change_password` hash, peak RAM fluctuates by ~`18 MiB` depending on whether a hash coincides with peak socket buffers (e.g., `1,375` VUs peaked at `59.07 MiB` vs `1,400` VUs at `76.81 MiB`). `1,425` VUs is the highest verified 30s non-OOM run; `1,375` VUs leaves ~`21 MiB` of headroom.

The benchmark used an expanded issue-management workload and disabled Discord delivery.

The practical ceiling for consistently responsive interactions was approximately 200–350 continuously hammering clients on a 1 CPU host. Human traffic is substantially less concentrated, but hardware, data volume, and workload distributions should be measured for the deployment.

## Rate Limiter Trade-off

Ingest, auth, and invite rate limiters use direct `governor` (`DefaultKeyedRateLimiter`, lock-free per-key `AtomicU64` CAS) wrapped in `RwLock<Arc<...>>` for zero-restart updates via `/settings`.

- Changing a rate or burst setting swaps in a fresh limiter instance and resets active per-key buckets for that limiter (accepted trade-off for rare superadmin config changes; untouched limiters are not reset).
- `retain_recent()` and `shrink_to_fit()` run on all three limiters inside the 300 s maintenance loop.

## Optimization Evidence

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

```bash
./scripts/bench-docker.sh

MEM_LIMIT=64m CPU_LIMIT=0.5 DURATION=60 VUS=200 \
  ./scripts/bench-docker.sh

MEM_LIMIT=128m CPU_LIMIT=1 DURATION=30 VUS=400 \
  ./scripts/bench-docker.sh
```
