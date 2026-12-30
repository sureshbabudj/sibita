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
| Session revocation | Password changes, password resets, logout-all, account deletion, and disable operations remove sessions |
| Password reset token | 256-bit CSPRNG token in `/reset-password#<token>` fragment; SHA-256 digest in `password_reset_tokens.token_hash`; single-use, 60-minute TTL |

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
| Password reset | Requires global SMTP (`503` checked before user lookup); uniform `202` response with off-request SMTP send prevents account enumeration; consumes token, deletes sibling tokens, and revokes all sessions in one transaction |

## Invitations

Invitations use a 32-byte CSPRNG token delivered in the `/invite#<token>` URL fragment. Only the SHA-256 digest is stored. When project override or global SMTP is configured, the invitation email is sent directly and `invite_token` is omitted from the API response.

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
- Requires `x-app-key`: a key of the target project, or the optional `APP_INGEST_KEY`.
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
| Ingest rate | `governor` per-IP GCRA (default 1 token / 6s, burst 10; live-editable in `/settings`) |
| Auth limiter | `governor` per-IP GCRA (pruned every 300s via `retain_recent()`) |
| Invite limiter | `governor` per-IP GCRA (pruned every 300s via `retain_recent()`) |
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
| Project ingest keys | Rotate under **Project → Ingest keys**: create the new key, update apps, revoke the old one. Revoke at once if leaked |
| `APP_INGEST_KEY` | Optional and valid for every project; unset it once apps use project keys |
| `DISCORD_WEBHOOK_URL` | Legacy fallback; leave empty if using `/integrations` and keep out of logs/source control |
| `BOOTSTRAP_ADMIN_*` | Set all three only when `users` is empty; remove all three together after first boot |
| SMTP credentials | Use dedicated revocable accounts; `smtp_password` is stored in SQLite `config_json` (protect `/data` and backups) |
| Session cookies | Never log `Cookie` or `Set-Cookie` headers |
| Invitations & resets | Raw tokens occur only in URL `#<token>` fragments, emailed links, and redemption requests; never stored or logged in plaintext |

Project ingest keys are stored in plain text in SQLite so owners can reveal and copy them, so protect the database file and its backups. They can only submit issues to their own project. Creating and revoking keys is audited.

## Outbound Integration Security

- **SMTP encryption:** Always use `tls` (`465`) or `starttls` (`587`) in production. Both verify server certificates strictly against bundled Mozilla root CAs (`webpki-roots`). `tls_mode: "none"` is enforced as local-only (`localhost`, `127.0.0.1`, `::1`, `host.docker.internal`).
- **Sender authentication:** Configure **DKIM** and merge **SPF** into your single `v=spf1` DNS record for your `From` domain so mail is authenticated and avoids `via` warnings.
- **Database & backup access:** SMTP passwords and webhook URLs live inside SQLite `config_json` (`global_integrations` / `project_integrations`). API responses redact `smtp_password`, so restrict filesystem access to `/data` and encrypt off-host backups.
- **Webhook URL trust (SSRF):** Saved Slack, Discord, and generic webhook URLs are not currently filtered for HTTPS-only or private IP ranges. Treat superadmin and project-owner roles as trusted operators, and avoid pasting untrusted endpoints.
- **Email template safety:** All dynamic fields in HTML email templates are HTML-escaped, `brand_color` is restricted to `#RRGGBB`, and `logo_url` allows only `http://` or `https://`.
- **Comment `@mentions`:** Mention parsing skips code spans/blocks and email addresses, caps at `20` unique mentions per comment, excludes self-mentions, and resolves strictly against active members of that ticket's project (no cross-project lookup or spam).
- **Issue deletion:** Only project owners and superadmins can delete tickets (`Role::Owner`). Editors and viewers cannot delete.
- **Local sandboxes:** Keep dev capture tools (Mailpit, `webhook-tester`) bound strictly to `127.0.0.1` — never expose them publicly.

See [Configuration](./01-configuration.md) and [Deployment](./02-deployment.md) before production exposure.
