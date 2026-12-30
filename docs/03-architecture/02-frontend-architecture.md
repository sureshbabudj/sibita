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
| `/tickets` | Kanban board for one project (`?project_id=`, else the last used) |
| `/issues` | All visible issues (Table + split-pane Triage view) |
| `/tickets/new` | Create issue |
| `/tickets/:id` | Full issue detail |
| `/projects` | Paginated project cards (10/page, infinite scroll) |
| `/projects/new` | Create project |
| `/projects/:id` | Project details (`General`, `Users`, `Kinds`, `Swimlanes`, `Integrations`, `Ingest keys`) |
| `/kinds` | Global and project kinds (split-pane editor) |
| `/statuses` | Global and project statuses (split-pane editor) |
| `/integrations` | Global notification defaults (superadmin) |
| `/settings` | Global runtime settings (superadmin) |
| `/team` | Members, invitations, users, and audit |
| `/account` | Profile, sessions, and shortcuts cheat-sheet |
| `/invite` | Invitation redemption |
| `/docs` | Public embedded documentation |

## Issue Detail Reuse

The slide-over and full-page issue views share `IssueDetailContent`. The difference is layout: `TicketSheet` opens in a side drawer, while `TicketDetailPage` renders the same content as a route.

## Search, Filters, and Paging

The board and All Issues keep their filters in the URL. Searching, filtering, sorting, and paging happen on the server; search input is debounced by 250 ms. Both use `useInfiniteQuery` with the `x-next-cursor` response header.

## Recently Used Projects

Recently used project IDs are kept in `localStorage` (`sibita_recent_projects_<userId>`), so they are per user and per browser. They order project lists and pick the board that opens when the URL has no `project_id`.

## Drag and Drop

The board uses `@dnd-kit/core` with pointer activation distance. Status changes are applied through React Query cache updates and reconciled with the backend. Project and status compatibility is enforced server-side.

## Documentation Viewer

The docs viewer is a lazy route. It:

- Loads `docs/**/*.md` at build time through `import.meta.glob`.
- Reads frontmatter for title, section, slug, and order.
- Renders headings, lists, tables, quotes, code blocks, and Mermaid diagrams.
- Pre-renders fenced Mermaid blocks to static SVG at build time with Pele, so no diagram runtime ships to the browser.
- Resolves relative Markdown links into `/docs/...` routes.
- Searches titles and body text without a search service.
- Pre-renders every standalone docs route to nested `index.html` files during `build:docs` using Vite SSR output and `react-dom/server`, then hydrates on the client.

The documentation source remains plain Markdown and is also copied into the Docker build stage.
