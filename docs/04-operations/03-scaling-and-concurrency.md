---
title: Scaling and Concurrency
section: Operations
slug: operations/scaling
order: 5
---

# Scaling and Concurrency

Sibita is optimized for a single host with one SQLite file.

## Runtime Model

```mermaid
flowchart LR
    HTTP["HTTP requests"]
    Runtime["Single-thread Tokio runtime"]
    Writer["One SQLite writer"]
    Readers["Read pool"]
    Auth["Argon2id permit"]
    Discord["Discord worker"]

    HTTP --> Runtime
    Runtime --> Writer
    Runtime --> Readers
    Runtime --> Auth
    Runtime --> Discord
```

| Resource | Behavior |
| --- | --- |
| HTTP runtime | Tokio `current_thread` minimizes executor overhead |
| Writer pool | One SQLite connection |
| Reader pool | 2 connections on one core, 4 on multicore |
| Password hashing | One permit allows at most one active Argon2id operation |
| Discord delivery | Bounded channel and background worker |
| Maintenance | Every 5 minutes, pruning limiter entries and expired records |

## Recommended Starting Point

| Profile | Memory | CPU | Starting use |
| --- | ---: | ---: | --- |
| Minimal | 64 MiB | 0.5 CPU | Small homelab or low-volume deployment |
| Recommended | 128 MiB | 1 CPU | Small team or mixed public intake |
| Comfortable | 256 MiB | 2 CPUs | Larger active team and read-heavy workload |

For measured benchmark history and reproducible commands, see [Performance benchmarks](../05-reference/04-performance.md).

## Scaling Rules

1. Scale memory and CPU vertically before changing the database.
2. Tune `READ_DB_MAX_CONNECTIONS` only if the CPU and read latency justify it.
3. Keep SQLite on a local, persistent volume rather than a network filesystem.
4. Disable or set retention only after validating deletion requirements.
5. Add SQLite pagination or server-side search before using it as a shortcut for a known data volume problem.
6. Move to PostgreSQL only when multi-instance writes, high availability, or a sustained write-throughput requirement is real.

## Capacity Limits

SQLite is designed for serial writes. Long transactions, frequent writes, and large JSON payloads should be minimized. Public ingest dedupe and team issue mutations may contend on the same writer.

Do not run multiple Sibita instances against the same SQLite file. SQLite WAL and application-level state are not a horizontal application cluster.
