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

## Benchmark Source

The repository includes measured benchmark findings in [Performance benchmark findings](../performance.md). Use that file for the latest tables and historical before/after comparisons.

## Practical Capacity

| Dimension | Guidance |
| --- | --- |
| Memory | 64–128 MiB is practical for small deployments |
| CPU | 0.5–1 CPU handles a small team or moderate public intake |
| SQLite | One local persistent file |
| Horizontal scaling | Not supported against one SQLite file |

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
