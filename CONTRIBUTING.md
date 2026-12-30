# Contributing to Sibita

Thanks for considering a contribution. Bug reports, documentation improvements, and focused pull requests are welcome.

Repository: https://github.com/sureshbabudj/sibita

## Before You Start

- Search existing issues before opening a new one.
- For larger features or behavior changes, open an issue first so the approach can be agreed on.
- Do not report security vulnerabilities in public issues. Follow [SECURITY.md](./SECURITY.md).

## Local Setup

Prerequisites: Rust stable, Node.js 20+, npm, and SQLite 3 on your `PATH`.

```bash
cp .env.example .env
npm ci
npm --prefix frontend ci
```

Start the frontend and backend in separate terminals:

```bash
# Terminal 1: Vite dev server on http://localhost:5173
npm run dev

# Terminal 2: Axum API on http://localhost:8080
cd backend
cargo run --bin sibita
```

Create a local admin account if needed:

```bash
cd backend
cargo run --bin create_admin -- \
  admin@example.com \
  admin \
  replace-with-a-strong-password
```

Optional notification sandbox (Mailpit + webhook tester):

```bash
npm run dev:mail
```

## Checks Before Opening a Pull Request

Frontend:

```bash
cd frontend
npm test
npm run lint
npm run build
npm run build:docs
```

Backend:

```bash
cd backend
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## Guidelines

- Keep changes focused and consistent with the existing TypeScript/React and Rust/Axum patterns.
- Add or update tests for behavior changes.
- Add a numbered migration in `backend/migrations/` for schema changes; do not edit already-applied migrations.
- Update the relevant Markdown in `docs/` when changing configuration, API behavior, or UI flows.
- Include screenshots for visible UI changes when practical.
- Avoid adding a new dependency when the existing stack can solve the problem cleanly.
- Preserve the standalone docs build and its pre-rendered HTML routes.

## Pull Requests

Describe what changed, why it changed, and how it was tested. Link the related issue when one exists. Keep commits and pull requests scoped to a single concern where possible.

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](https://github.com/sureshbabudj/sibita/blob/master/LICENSE).
