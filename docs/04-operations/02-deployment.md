---
title: Deployment
section: Operations
slug: operations/deployment
order: 4
---

# Deployment

## Docker Deployment

The Docker image is multi-stage:

1. Build React with Node.
2. Build the Rust binary with the React `dist` directory embedded.
3. Copy the binary into a distroless runtime image.

```bash
docker build -t sibita .
docker run -d \
  --name sibita \
  --restart unless-stopped \
  --memory=128m \
  --memory-swap=128m \
  --cpus=1 \
  -p 127.0.0.1:8080:8080 \
  --env-file .env \
  -v "$(pwd)/data:/data" \
  sibita
```

`--memory=128m` leaves comfortable headroom; the image is load tested at `80 MiB` / `1 CPU` (`./deploy.sh` uses that memory limit with `0.5` CPU).

Bind the container to loopback and place a TLS reverse proxy in front of it. The repository also includes `docker-compose.yml` for the published image with the same limits and volume. Copy `.env.example` to `.env`, fill in the required values, then run `docker compose up -d`. After first boot, remove `BOOTSTRAP_ADMIN_*` from `.env` and run `docker compose up -d --force-recreate`.

## Reverse Proxy Requirements

The proxy must:

- Preserve the `/api`, `/ingest`, `/health`, and `/docs` routes.
- Terminate TLS.
- Set `COOKIE_SECURE=true`.
- Set `ALLOWED_ORIGINS` to the public HTTPS origin.
- Strip or overwrite `X-Forwarded-For` and `X-Real-IP`.
- Keep `TRUST_PROXY_HEADERS=false` unless the proxy configuration is fully trusted.

## Example Caddy Shape

```text
tickets.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

## Deployment Checklist

| Check | Recommended state |
| --- | --- |
| HTTPS | Enabled through reverse proxy or platform edge |
| Session cookie | `COOKIE_SECURE=true` |
| Allowed origin | Exact public origin only |
| Ingest keys | Generate per project after sign-in; leave `APP_INGEST_KEY` unset |
| Database volume | `/data` persisted |
| Disk monitoring | Alert before SQLite volume exhaustion |
| Backup | Automated online backup |
| Logs | No secrets or cookie headers |
| Health check | `GET /health` |
| Resource limits | Explicit memory and CPU limits |

## Native Deployment

For native deployment:

1. Build the frontend.
2. Copy `frontend/build` into `backend/frontend_dist`.
3. Build `cargo build --release --locked --bin sibita`.
4. Run the binary with a writable SQLite directory.
5. Put the process behind HTTPS.

## Graceful Shutdown

Sibita handles SIGINT and SIGTERM. It stops the maintenance loop, drains the Discord queue, and closes SQLite pools before exit.
