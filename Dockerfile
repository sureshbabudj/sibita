# Stage 1: Build React Frontend
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend-builder
ARG VITE_DOCS_URL=/docs
ENV VITE_DOCS_URL=$VITE_DOCS_URL
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY docs/ /app/docs/
COPY CONTRIBUTING.md SECURITY.md /app/
COPY frontend/ ./
RUN npm run build

# Stage 2: Build Rust Backend (with React dist/ embedded inside)
FROM rust:1-alpine AS backend-builder
RUN apk add --no-cache musl-dev
WORKDIR /app/backend
COPY backend/Cargo.toml backend/Cargo.lock ./
# Cache dependencies first
RUN mkdir src && echo "pub fn _stub() {}" > src/lib.rs && echo "fn main() {}" > src/main.rs \
    && cargo build --release --locked --bin sibita && rm -rf src
COPY backend/src ./src
COPY backend/migrations ./migrations
COPY --from=frontend-builder /app/frontend/build ./frontend_dist
RUN touch src/lib.rs src/main.rs && cargo build --release --locked --bin sibita

# Stage 3: Ultra-minimal Runtime Image (~15 MB)
FROM gcr.io/distroless/static-debian12
WORKDIR /app
COPY --from=backend-builder /app/backend/target/release/sibita /app/sibita
ENV RUST_LOG=info
EXPOSE 8080
ENTRYPOINT ["/app/sibita"]
