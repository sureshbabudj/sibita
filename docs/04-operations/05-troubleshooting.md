---
title: Troubleshooting
section: Operations
slug: operations/troubleshooting
order: 7
---

# Troubleshooting

## Server Will Not Start

| Symptom | Check |
| --- | --- |
| Invalid Discord URL | Use a valid `https://` URL |
| Database busy or missing | Verify `DATABASE_URL` and directory permissions |
| Address already in use | Change `PORT` or stop the conflicting process |

## `/health` Is Unavailable

- Confirm the process is listening on the expected port.
- Check the reverse proxy route.
- Inspect whether the read SQLite pool can execute `SELECT 1`.
- Review container logs through `RUST_LOG=debug` only during diagnosis.

## Login Returns `401`

- Confirm the email and password.
- Confirm the account is active.
- Verify `COOKIE_SECURE` matches the browser scheme.
- Verify `ALLOWED_ORIGINS` or the same-host origin check.
- Clear stale cookies after changing the domain or scheme.

## Cross-Origin Ingest Is Rejected

- Send `Content-Type: application/json`.
- Send `x-app-key` with a key of the target `project_id` (or `APP_INGEST_KEY`, if set).
- A `401` after rotating means the app still uses a revoked key.
- Verify the server is reachable through HTTPS.
- Confirm the public origin is not blocked by the reverse proxy.

## Browser Mutations Return Forbidden

Check `Origin` handling:

```dotenv
ALLOWED_ORIGINS=https://tickets.example.com
TRUST_PROXY_HEADERS=false
COOKIE_SECURE=true
```

The browser origin must match the configured origin exactly.

## SQLite Returns Busy or Lock Errors

- Check for multiple writers or another Sibita process.
- Confirm one Sibita instance owns the database.
- Avoid network-mounted SQLite storage.
- Avoid long shell transactions against the live database.
- Use online backup instead of copying database files.

## Discord Messages Are Missing

- Confirm `DISCORD_WEBHOOK_URL` is a valid HTTPS URL.
- Check application logs for webhook delivery failures.
- Check Discord webhook status and permissions.
- Confirm load tests have not intentionally set the URL to empty.

## Memory or Latency Spikes

- Lower concurrent load or scale CPU and memory.
- Set `READ_DB_MAX_CONNECTIONS` only after measuring read latency.
- Verify Argon2id `503` backpressure is not expected under a login burst.
- Check the database size and retention policy.
- See [Scaling and concurrency](./03-scaling-and-concurrency.md).
