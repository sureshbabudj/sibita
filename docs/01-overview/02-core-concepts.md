---
title: Core Concepts
section: Overview
slug: overview/core-concepts
order: 2
---

# Core Concepts

## Projects

A project is the primary isolation and workflow boundary. Tickets, kinds, statuses, members, and invitations belong to a project.

## Kinds

Kinds classify the reason or type of an issue.

| Kind scope | Behavior |
| --- | --- |
| Global | Defined once and optionally enabled by projects |
| Project-local | Defined for one project only |
| Effective kind | The union of the project's enabled global kinds and local kinds |

Global kinds must be enabled by a project before they can be used for a ticket.

## Statuses

Statuses are workflow columns. Projects enable global statuses or define project-local statuses.

Each enabled status has a unique integer weight within the project. Lower weights appear earlier in the Kanban board. Gaps in weights make later insertion easier.

## Tickets

A ticket records:

| Group | Fields |
| --- | --- |
| Identity | Project, kind, status, priority |
| Reporter | Name and email |
| Content | Title and Markdown description |
| Ownership | Assignee, labels |
| Collaboration | Comments, work logs, attachments, votes, watchers |
| Lifecycle | Created timestamp, updated timestamp, history |

Public ingest and authenticated creation differ in priority handling and authorization, but both create the same ticket record.

## Roles

| Role | Scope |
| --- | --- |
| Viewer | Read and participate within an assigned project |
| Editor | Create and edit project issues |
| Owner | Manage project settings, members, and invitations |
| Superadmin | Manage users and view audit events across the system |

## Sessions

Authentication creates an opaque, revocable server-side session. Password changes and administrative disable operations revoke active sessions.

## Audit

Administrative and security-sensitive actions create audit events. Denied operations are also recorded after transaction rollback.

Continue with [Installation](../02-getting-started/01-setup-and-installation.md).
