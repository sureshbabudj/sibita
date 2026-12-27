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

| Profile | Peak memory | Throughput | Key result |
| --- | ---: | ---: | --- |
| `64 MiB`, `0.5 CPU`, 200 VUs | 33.79 MiB | 385.4 req/s | Zero OOMs and zero HTTP 500s |
| `128 MiB`, `1 CPU`, 200 VUs | 33.88 MiB | 776.7 req/s | Zero HTTP 500s |
| `128 MiB`, `1 CPU`, 400 VUs | 40.30 MiB | 857.2 req/s | No OOM under the benchmark |
| `80 MiB`, `1 CPU`, 1,000 VUs | 61.90 MiB | 822.4 req/s | Survives close to the hard memory ceiling |
| `80 MiB`, `1 CPU`, 1,500 VUs | OOM above 80 MiB | N/A | Container killed |

The benchmark used an expanded issue-management workload and disabled Discord delivery.

The practical ceiling for consistently responsive interactions was approximately 200–350 continuously hammering clients on a 1 CPU host. Human traffic is substantially less concentrated, but hardware, data volume, and workload distributions should be measured for the deployment.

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
