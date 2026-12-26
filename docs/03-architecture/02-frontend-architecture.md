---
title: Frontend Architecture
section: Architecture
slug: architecture/frontend
order: 3
---

# Frontend Architecture

The frontend is a React 19 and TypeScript single-page application built with Vite and Tailwind CSS.

## Main Areas

| Path | Responsibility |
| --- | --- |
| `src/App.tsx` | Query client, routes, authentication gate, navigation, and theme |
| `src/lib/api.ts` | Same-origin fetch wrapper and typed endpoint methods |
| `src/types.ts` | Frontend mirrors of backend DTOs |
| `src/pages/*` | Route-level workspace screens |
| `src/components/*` | Shared issue, navigation, editor, and dialog components |
| `src/components/ui/*` | Radix-based primitives |
| `src/docs-viewer/*` | Embedded documentation loader and renderer |

## State and Data Flow

```mermaid
flowchart LR
    Route["React route"]
    Query["TanStack Query"]
    API["api.ts"]
    Backend["Axum /api routes"]
    Cache["Query cache"]

    Route --> Query
    Query --> API
    API --> Backend
    Backend --> API
    API --> Cache
    Cache --> Route
```

The application uses TanStack Query for server state. Components do not maintain parallel copies of project or ticket data unless a short-lived form state requires it. Mutations invalidate related query keys before or after successful operations.

## Routes

| Route | Purpose |
| --- | --- |
| `/tickets` | Kanban board |
| `/issues` | All visible issues table |
| `/tickets/new` | Create issue |
| `/tickets/:id` | Full issue detail |
| `/projects` | Projects and project management |
| `/projects/new` | Create project |
| `/kinds` | Global and project kinds |
| `/statuses` | Global and project statuses |
| `/team` | Members, invitations, users, and audit |
| `/account` | Profile and session management |
| `/invite` | Invitation redemption |
| `/docs` | Public embedded documentation |

## Issue Detail Reuse

The slide-over and full-page issue views share `IssueDetailContent`. The difference is layout: `TicketSheet` opens in a side drawer, while `TicketDetailPage` renders the same content as a route.

## Drag and Drop

The board uses `@dnd-kit/core` with pointer activation distance. Status changes are applied through React Query cache updates and reconciled with the backend. Project and status compatibility is enforced server-side.

## Documentation Viewer

The docs viewer is a lazy route. It:

- Loads `docs/**/*.md` at build time through `import.meta.glob`.
- Reads frontmatter for title, section, slug, and order.
- Renders headings, lists, tables, quotes, code blocks, and Mermaid diagrams.
- Resolves relative Markdown links into `/docs/...` routes.
- Searches titles and body text without a search service.

The documentation source remains plain Markdown and is also copied into the Docker build stage.
