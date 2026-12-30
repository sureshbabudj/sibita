---
title: System Overview
section: Architecture
slug: architecture/system
order: 1
---

# System Overview

Sibita is a monolithic, single-process application with embedded web assets.

## Component Diagram

```mermaid
flowchart TB
    subgraph External["External actors"]
        User["Signed-in team"]
        Public["Public submitter"]
        Discord["Discord"]
    end

    subgraph Sibita["Sibita process"]
        SPA["Embedded React SPA"]
        Router["Axum router"]
        Auth["Session and RBAC"]
        Routes["API routes"]
        Pools["SQLite pools"]
        Worker["Discord worker"]
    end

    subgraph Storage["Local storage"]
        SQLite[("SQLite database")]
    end

    User --> SPA
    SPA --> Router
    Public -->|/ingest| Router
    Router --> Auth
    Router --> Routes
    Auth --> Pools
    Routes --> Pools
    Pools --> SQLite
    Routes --> Worker
    Worker --> Discord
```

## Runtime Responsibilities

| Responsibility | Implementation |
| --- | --- |
| Static assets | `rust-embed` and `axum-embed` |
| API | Axum route handlers |
| Sessions | Opaque cookie plus SHA-256 digest lookup |
| Authorization | Superadmin and project membership checks |
| Mutations | SQLx and explicit SQLite transactions |
| Read path | Separate read-only SQLx pool |
| Notifications | Tokio channel plus background worker |
| Maintenance | Five-minute pruning task |

## Public and Authenticated Paths

| Path | Authentication | CORS |
| --- | --- | --- |
| `/` and `/docs` | Not required | Same-origin SPA assets |
| `/health` | Not required | Not a browser mutation |
| `/ingest` | Project key or optional shared key | Cross-origin POST and OPTIONS allowed |
| `/api/auth/*` | Cookie where applicable | Same-origin only |
| `/api/*` | Cookie or project role | Same-origin only |

## Deployment Unit

Docker packages the frontend and backend into one image. The container exposes one HTTP port and requires one persistent directory for SQLite.

Continue with [Backend architecture](./01-backend-architecture.md) and [Frontend architecture](./02-frontend-architecture.md).
