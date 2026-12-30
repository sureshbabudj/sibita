---
title: Credits
order: 3
---

# Credits

Sibita exists because of the people who build and maintain open source software, usually in their own time. Thank you to every author, maintainer, and contributor behind the projects below.

## Backend

| Project | What it does for Sibita |
| --- | --- |
| [Rust](https://www.rust-lang.org/) | The language behind the server |
| [SQLite](https://sqlite.org/) | The database |
| [Axum](https://github.com/tokio-rs/axum) | HTTP API |
| [Tokio](https://tokio.rs/) | Async runtime |
| [Tower HTTP](https://github.com/tower-rs/tower-http) | HTTP middleware |
| [SQLx](https://github.com/launchbadge/sqlx) | Database access and migrations |
| [Serde](https://serde.rs/) and [serde_json](https://github.com/serde-rs/json) | Serialization |
| [Reqwest](https://github.com/seanmonstar/reqwest) | Outgoing HTTP requests |
| [Lettre](https://lettre.rs/) | Email delivery |
| [rust-embed](https://crates.io/crates/rust-embed) and [axum-embed](https://github.com/informationsea/axum-embed) | Embeds the web app in the binary |
| [governor](https://github.com/boinkor-net/governor) | Rate limiting |
| [argon2](https://github.com/RustCrypto/password-hashes), [sha2](https://github.com/RustCrypto/hashes), [getrandom](https://github.com/rust-random/getrandom), and [base64](https://github.com/marshallpierce/rust-base64) | Password hashing, tokens, and encoding |
| [tracing](https://github.com/tokio-rs/tracing) | Logging |
| [thiserror](https://github.com/dtolnay/thiserror) | Error types |
| [dotenvy](https://github.com/allan2/dotenvy) | Environment files |

## Frontend

| Project | What it does for Sibita |
| --- | --- |
| [React](https://react.dev/) | User interface |
| [React Router](https://reactrouter.com/) | Routing |
| [TanStack Query](https://tanstack.com/query) | Server data and caching |
| [Tailwind CSS](https://tailwindcss.com/) | Styling |
| [shadcn/ui](https://ui.shadcn.com/) | Component foundations |
| [Radix UI](https://www.radix-ui.com/primitives) | Accessible primitives |
| [dnd kit](https://dndkit.com/) | Drag and drop on the board |
| [Lucide](https://lucide.dev/) | Icons |
| [Sonner](https://sonner.emilkowal.ski/) | Toast notifications |
| [class-variance-authority](https://cva.style/), [clsx](https://github.com/lukeed/clsx), and [tailwind-merge](https://github.com/dcastil/tailwind-merge) | Class name handling |
| [Archivo](https://github.com/Omnibus-Type/Archivo) and [IBM Plex](https://github.com/IBM/plex) | Typefaces |

## Build, Test, and Delivery

| Project | What it does for Sibita |
| --- | --- |
| [TypeScript](https://www.typescriptlang.org/) | Type checking |
| [Vite](https://vite.dev/) | Frontend builds |
| [Vitest](https://vitest.dev/) | Tests |
| [Testing Library](https://testing-library.com/) and [jsdom](https://github.com/jsdom/jsdom) | Component testing |
| [ESLint](https://eslint.org/) and [Prettier](https://prettier.io/) | Linting and formatting |
| [Pele](https://pele.run/) | Renders the documentation diagrams |
| [Mermaid](https://mermaid.js.org/) | The diagram syntax used in these docs |
| [Node.js](https://nodejs.org/) | Build tooling |
| [Alpine Linux](https://alpinelinux.org/) and [Distroless](https://github.com/GoogleContainerTools/distroless) | Container build and runtime images |

## And Many More

These projects depend on many others. The complete lists are in [package.json](https://github.com/sureshbabudj/sibita/blob/master/frontend/package.json) and [Cargo.toml](https://github.com/sureshbabudj/sibita/blob/master/backend/Cargo.toml). Each project is distributed under its own license.

If we have missed someone, please [open an issue](https://github.com/sureshbabudj/sibita/issues).
