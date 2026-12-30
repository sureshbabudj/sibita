---
title: First Run
section: Getting Started
slug: getting-started/first-run
order: 3
---

# First Run

This checklist gets a team from an empty database to a usable project.

## 1. Initialize Configuration

Set a persistent SQLite path and your public origin:

```dotenv
DATABASE_URL=sqlite:/data/tickets.db?mode=rwc
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://tickets.example.com
TRUST_PROXY_HEADERS=false
AUDIT_RETENTION_DAYS=90
```

For exact defaults and validation behavior, see [Configuration](../04-operations/01-configuration.md).

## 2. Start the Server

```bash
docker run -d \
  --name sibita \
  --env-file .env \
  -p 127.0.0.1:8080:8080 \
  -v "$(pwd)/data:/data" \
  sibita
```

Check the health endpoint:

```bash
curl -f http://127.0.0.1:8080/health
```

## 3. Create the Superadmin

Run the bootstrap helper against the same database:

```bash
cd backend
cargo run --bin create_admin
```

Use the account to sign in at `/`.

## 4. Create a Project

Open **Projects**, then **New project**. Supply:

- A unique project name.
- At least one effective kind.
- One or more weighted statuses.

Global kinds and statuses are seeded by migration `0001_initial.sql`.

Then open the project's **Ingest keys** tab and select **Generate key**.

## 5. Invite a Team

Open **Team & Access** and create an invitation:

| Role | Recommended use |
| --- | --- |
| Owner | Project administrator |
| Editor | Triage and issue maintenance |
| Viewer | Read-only stakeholder or reporter |

The raw invitation token is returned once through the API/UI and belongs in the `#token=...` fragment.

## 6. Submit a Test Issue

Copy the project's key, then use it with that project's ID:

```bash
export SIBITA_INGEST_KEY=paste-the-project-key

curl -X POST http://127.0.0.1:8080/ingest \
  -H "Content-Type: application/json" \
  -H "x-app-key: $SIBITA_INGEST_KEY" \
  -d '{
    "project_id": 1,
    "kind_id": 1,
    "title": "Test issue",
    "description": "Created during first-run setup",
    "website": ""
  }'
```

The issue should appear in the project's default status.
