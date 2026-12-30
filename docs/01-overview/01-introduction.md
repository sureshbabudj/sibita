---
title: Introduction
section: Overview
slug: overview/introduction
order: 1
---

# Sibita

**Si**ngle + **Bi**nary + **T**icket + **A**dmin

Sibita is a lightweight, self-hosted issue intake and project workspace. It combines a React interface, an Axum HTTP API, SQLite persistence, authentication, and Discord notifications in one deployable Rust binary.

## Why Sibita

Sibita is designed for small teams and operators that need an issue workflow without running or paying for a separate database, cache, queue, frontend server, and SaaS ticketing system.

| Use case | Typical fit |
| --- | --- |
| Public waitlists and feedback | One shared ingest endpoint across several landing pages |
| Bug intake | Public submissions become assigned, tracked issues |
| Small internal support queues | Projects, roles, comments, work logs, and audit history |
| Low-resource deployments | SQLite and a small single-binary runtime |
| Self-hosted teams | Opaque cookie sessions, Argon2id passwords, and project RBAC |

## Core Capabilities

- Public issue intake with per-project keys, honeypot, deduplication, and rate limits.
- Projects with global or project-local kinds and statuses.
- A Kanban board per project, plus table, detail-sidebar, and full-page issue views.
- Owners, editors, viewers, superadmins, invitations, and an audit trail.
- Comments, work logs, URL attachments, votes, watchers, assignees, labels, and history.
- Markdown editing and safe React-based rendering.
- Embedded React SPA and documentation in the backend binary.
- Discord notifications for new issues.

## System at a Glance

```mermaid
flowchart LR
    Browser["Browser / React SPA"]
    Form["Landing page or app"]
    Binary["Sibita binary"]
    API["Axum API"]
    SPA["Embedded SPA"]
    SQLite[("SQLite")]
    Discord["Discord webhook"]

    Browser -->|HTTP + session cookie| Binary
    Form -->|POST /ingest + app key| Binary
    Binary --> API
    Binary --> SPA
    API --> SQLite
    API -->|enqueue| Discord
```

| Component | Technology | Responsibility |
| --- | --- | --- |
| Web UI | React 19, TypeScript, Vite | Workspace, issue views, authentication, and docs |
| API | Axum 0.8, Tokio | HTTP routes, validation, sessions, authorization, and Discord queue |
| Data | SQLite through SQLx | Projects, users, issues, memberships, sessions, and collaboration records |
| Deployment | Docker or native binary | Serves the SPA, API, and docs from one process |

## Start Here

Repository: [github.com/sureshbabudj/sibita](https://github.com/sureshbabudj/sibita)

| Goal | Read |
| --- | --- |
| Install and run Sibita | [Setup and installation](../02-getting-started/01-setup-and-installation.md) |
| Understand projects and roles | [Core concepts](./02-core-concepts.md) |
| Develop locally | [Local development](../02-getting-started/02-local-development.md) |
| Understand the implementation | [System architecture](../03-architecture/01-system-overview.md) |
| Operate in production | [Deployment](../04-operations/02-deployment.md) |
| Integrate through HTTP | [API reference](../05-reference/01-api.md) |
| Contribute or report an issue | [GitHub repository](https://github.com/sureshbabudj/sibita) |
| Read contribution guidelines | [Contributing](/docs/community/contributing/) |
| Report a vulnerability privately | [Security Policy](/docs/community/security/) |

