---
title: UI and Workflows
section: Architecture
slug: architecture/ui-workflows
order: 4
---

# UI and Workflows

## Primary User Journey

```mermaid
flowchart TD
    Login["Sign in"] --> Board["Kanban board"]
    Login --> Issues["All issues"]
    Board --> Sheet["Issue slide-over"]
    Issues --> Sheet
    Sheet --> Page["Full issue page"]
    Board --> Drag["Change status by drag"]
    Page --> Details["Comments, logs, and attachments"]
    Page --> Fields["Assignee and labels"]
    Login --> Projects["Projects"]
    Projects --> Members["Project members"]
    Login --> Account["Account"]
    Account --> Sessions["Revoke sessions"]
```

## Issue Views

| View | Use |
| --- | --- |
| Kanban board | Triage one project by status (with drag-and-drop) |
| All Issues | Search, filter, and sort across accessible projects (Table or split-pane Triage view), 100 at a time with **Load more** |
| Ticket slide-over | Fast contextual editing |
| Full issue page | Bookmarkable, detailed issue view |
| Public ingest | Submit issues without signing in |

The sidebar shows the 8 most recently viewed projects with a **View all** link to `/projects`, where cards order most recently used first and lazy-load 10 per scroll. Projects use frameless `ProjectFolderIcon` monograms (first 2 letters, or initials for multi-word names). The issue detail toolbar stays minimal (`Status`, `Share`, `Export`, and `More` for `Delete`), because title, description, labels, type, priority, reporter, and assignee are edited inline and comments sit directly below the description.

Clicking an issue title opens the slide-over. Clicking the issue ID navigates to the full page.

## Project Workflow

1. Create or select a project.
2. Manage global and project-local kinds (including deleting unused local kinds) in `/projects/:id?tab=kinds`.
3. Configure enabled statuses and unique weights.
4. Manage project members from `/projects/:id?tab=users` (reusing the **Add existing user** and **Invite link** slide-over sheets from Team & Access) with owner, editor, or viewer roles.
5. Configure shared webhook URLs and SMTP defaults in `/integrations`, then turn providers **On** and set per-project status rules (including **Deleted**), comment/`@mention` toggles, and email branding in `/projects/:id?tab=integrations`.
6. Generate the project's ingest key in `/projects/:id?tab=ingest-keys`.
7. Create, import, or ingest issues.

## Role Matrix

| Role | Issue access | Administration |
| --- | --- | --- |
| Viewer | Read accessible projects and collaborate in allowed areas | Cannot edit issue fields or manage members |
| Editor | Create and edit issues | Cannot manage project membership or delete issues |
| Owner | Full issue workflow | Manage project members and invitations |
| Superadmin | Cross-project user and audit access | Manage users and superadmin flags |

Superadmins still need explicit owner or editor membership to create issues in a project.

## Keyboard and Interaction Patterns

| Shortcut or pattern | Behavior |
| --- | --- |
| `Ctrl/Cmd+K` | Open global search |
| `J` / `K` | Next / previous issue in **All Issues → Triage** |
| `A` | Assign selected issue to me in **All Issues → Triage** |
| `m` | Focus the comment composer |
| `@username` | Autocomplete active project members in comments (triggers at 2+ chars, 500ms debounce, 10/page scroll lazy load) |
| `Ctrl/Cmd+B`, `I`, `E`, `K` | Bold, italic, inline code, and link in the Markdown editor |
| Drag card | Change status |
| Issue title | Open slide-over |
| Issue ID | Open full issue route |
| Avatar menu | Access account and sign-out actions |

For domain definitions, continue with [Core concepts](../01-overview/02-core-concepts.md).
