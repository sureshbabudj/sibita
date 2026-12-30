---
title: Backups and Recovery
section: Operations
slug: operations/backups
order: 6
---

# Backups and Recovery

## Create an Online Backup

Never copy a live SQLite database file or WAL file with `cp` or `tar` while writes are active. Use SQLite backup support on the host against the bind-mounted data directory:

```bash
mkdir -p backups
sqlite3 ./data/tickets.db \
  ".backup './backups/tickets-$(date +%F-%H%M%S).db'"
```

The published image is distroless and contains no shell or `sqlite3` binary, so `docker exec sibita sqlite3 ...` is not available. For native deployments, substitute the host database path.

## Backup Scope

A complete backup must include:

| Item | Purpose |
| --- | --- |
| SQLite database | All application state |
| Environment file or secret manager entry | Runtime configuration and `APP_INGEST_KEY`, if used |
| Discord webhook configuration | Notification integration |
| Deployment manifest | Reverse proxy and container settings |

The generated React UI and Rust binary are reproducible artifacts, not application state.

## Recommended Schedule

| Deployment scale | Daily | Hourly |
| --- | :---: | :---: |
| Small team | Recommended | Optional |
| Public intake | Recommended | Recommended |
| High write volume | Recommended | Recommended |

Keep at least one off-host copy and periodically restore it into a test environment.

## Restore

1. Stop Sibita.
2. Restore the database into a new file.
3. Set `DATABASE_URL` to the restored file.
4. Start Sibita and verify `/health`.
5. Open an existing project and ticket.
6. Verify authentication and public ingest.

Do not place a restored database over a running instance.

## Recovery Risks

| Risk | Mitigation |
| --- | --- |
| Volume lost | Off-host backup |
| Corrupt live WAL | Restore from a verified backup |
| Secret lost | Recover from secret manager; rotate ingest keys (project keys are restored with the database) |
| Accidental retention prune | Test retention settings and restore if needed |
| Restored old sessions | Sessions may remain until expiry or revocation |
