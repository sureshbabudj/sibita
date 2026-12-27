---
title: Security and Audit
section: Operations
slug: operations/security
order: 1
---

# Security and Audit

## Authentication

Sibita uses opaque session cookies and Argon2id password hashes.

| Control | Implementation |
| --- | --- |
| Session token | 256-bit random token generated from the OS CSPRNG |
| Session storage | Only SHA-256 digest in `sessions.token_hash` |
| Cookie | `HttpOnly`, `SameSite=Lax`, `Path=/`, and optional `Secure` |
| Password hash | Argon2id with `m=19 MiB`, `t=2`, `p=1` |
| Login timing | A dummy Argon2id verification reduces identity timing differences |
| Auth concurrency | A single-permit semaphore bounds password-hashing memory |
| Session revocation | Password changes, logout-all, account deletion, and disable operations remove sessions |

## Authorization

Cookie-authenticated requests derive the current user from the session. The API applies both global and project scopes.

| Scope | Rule |
| --- | --- |
| Superadmin | User administration, audit viewing, and cross-project discovery |
| Project owner | Manage project settings, members, and invitations |
| Project editor | Create and edit issues |
| Project viewer | Read project issues and use allowed collaboration actions |

Superadmins do not receive implicit owner/editor issue permissions. They must be an explicit project member to create or edit project issues.

## Role and Account Guards

| Guard | Enforced behavior |
| --- | --- |
| Last active superadmin | Disabling, deleting, or demoting the final active superadmin is rejected |
| Last active project owner | Demoting or removing the final active owner is rejected |
| Account disable | Account status and session deletion are committed together |
| Account re-enable | Existing sessions are not restored; the user must sign in again |
| Password change | All existing sessions are revoked in the same transaction |

## Invitations

Invitations use a 32-byte CSPRNG token delivered in the `#token=...` URL fragment. Only the SHA-256 digest is stored.

| State | Meaning |
| --- | --- |
| Pending | Accepted by no one and not expired |
| Accepted | Token consumed; replay is rejected |
| Expired | Expires after 7 days |
| Revoked | Deleted by an administrator |

Acceptance is atomic:

1. Validate the origin and rate limit.
2. Hash the submitted token and locate the unique pending invitation.
3. Begin `BEGIN IMMEDIATE`.
4. Mark the invitation accepted.
5. Create or reuse the user.
6. Add the project membership.
7. Commit the complete operation once.

Existing users must match the canonical invitation email before membership is added.

## CSRF and CORS

Every cookie-authenticated mutation verifies `Origin` against the exact configured origins or the request host. `/api/*` routes do not permit cross-origin browser access.

`POST /ingest` is the only cross-origin API route. It:

- Requires `Content-Type: application/json`.
- Requires `x-app-key`.
- Allows `POST` and `OPTIONS`.
- Uses no browser credentials.

## Security Headers

Responses include:

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | Restricts scripts, styles, images, fonts, connections, frames, and form targets |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `no-referrer` |
| `X-Content-Type-Options` | `nosniff` |

Markdown and documentation are rendered as React elements, not HTML strings.

## Request Limits

| Limit | Policy |
| --- | --- |
| JSON body | 8 KiB |
| Ingest rate | Configured by the governor, normally 1 request per 120 seconds with burst 3 per IP |
| Auth limiter | Bounded in-memory TTL entries |
| Invite limiter | Bounded in-memory TTL entries |
| Public dedupe | Identical project, email, title, and description within 5 minutes |

Only enable `TRUST_PROXY_HEADERS=true` when a trusted reverse proxy overwrites forwarded IP headers. Never trust client-supplied forwarding headers directly on a public listener.

## Audit Events

The audit table records allowed and denied administrative actions. It intentionally omits foreign keys so history remains after the actor, target, or project is deleted.

| Field | Meaning |
| --- | --- |
| `ts` | UTC Unix timestamp |
| `actor_user_id` | User who initiated the action |
| `target_user_id` | User affected by the action |
| `project_id` | Project affected, when applicable |
| `action` | Stable action name |
| `outcome` | `allowed` or `denied` |
| `request_id` | Correlation identifier |
| `detail` | Non-secret JSON detail |

Passwords, session tokens, invitation tokens, and cookie values must not be written to audit detail or logs.

## Operational Secrets

| Secret | Handling |
| --- | --- |
| `APP_INGEST_KEY` | Generate a long random value; rotate external clients together |
| `DISCORD_WEBHOOK_URL` | Keep out of source control and logs |
| Session cookies | Never log `Cookie` or `Set-Cookie` headers |
| Invitations | Raw tokens occur only in the `#token=...` fragment and redemption request |

See [Configuration](./01-configuration.md) and [Deployment](./02-deployment.md) before production exposure.
