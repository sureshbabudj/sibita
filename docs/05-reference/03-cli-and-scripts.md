---
title: CLI and Scripts
section: Reference
slug: reference/cli
order: 3
---

# CLI and Scripts

## Rust Binaries

| Binary | Command | Purpose |
| --- | --- | --- |
| Server | `cd backend && cargo run --bin sibita` | Start the API and embedded UI |
| Admin bootstrap | `cd backend && cargo run --bin create_admin` | Create or verify an initial superadmin |
| Seed | `cd backend && cargo run --bin seed` | Populate development or benchmark data |

## Frontend Commands

| Command | Purpose |
| --- | --- |
| `npm ci` | Install locked dependencies |
| `npm run dev` | Start Vite |
| `npm run build` | Type-check and build production assets |
| `npm run build:docs` | Build the pre-rendered standalone GitHub Pages documentation site (base defaults to `/sibita/`, override with `VITE_DOCS_BASE`) |
| `npm test` | Run Vitest once |
| `npm run lint` | Run ESLint |
| `npm run format:check` | Check Prettier formatting |
| `npm run format` | Format frontend files |

## Rust Commands

| Command | Purpose |
| --- | --- |
| `cargo check --all-targets` | Compile all targets |
| `cargo fmt --check` | Check Rust formatting |
| `cargo clippy --all-targets -- -D warnings` | Run strict linting |
| `cargo test` | Run backend tests |
| `cargo build --release --locked --bin sibita` | Reproducible release build |

## Repository Scripts

| Script | Purpose |
| --- | --- |
| `deploy.sh` | Build and run the Docker image with the project's default limits |
| `scripts/deploy-docs-github-pages.sh` | Build docs and force-push `frontend/docs-build` to `gh-pages` |
| `scripts/bench-docker.sh` | Run Docker benchmarks |
| `scripts/loadtest.mjs` | Generate HTTP load |
| `scripts/export-fixtures.mjs` | Export benchmark fixtures |

## Benchmark Example

```bash
MEM_LIMIT=64m CPU_LIMIT=0.5 DURATION=60 VUS=200 \
  ./scripts/bench-docker.sh
```

Set `DISCORD_WEBHOOK_URL=` when load testing to avoid external notification traffic.
