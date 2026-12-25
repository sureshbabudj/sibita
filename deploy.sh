#!/usr/bin/env bash
set -euo pipefail

IMAGE_NAME="sibita:latest"
CONTAINER_NAME="sibita"
DATA_DIR="$(pwd)/data"

mkdir -p "$DATA_DIR"

if [ ! -f .env ]; then
  echo "ERROR: .env file not found. Copy .env.example to .env and fill in your secrets."
  exit 1
fi

echo "==> Building Docker image (multi-stage React + Rust)..."
docker build -t "$IMAGE_NAME" .

echo "==> Stopping existing container (if running)..."
docker rm -f "$CONTAINER_NAME" 2>/dev/null || true

echo "==> Starting container with strict 80 MB RAM limit..."
docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  --memory="80m" \
  --memory-swap="80m" \
  --cpus="0.5" \
  -p 8080:8080 \
  --env-file .env \
  -v "$DATA_DIR:/data" \
  "$IMAGE_NAME"

echo "==> Done! App running on http://localhost:8080"
docker stats --no-stream "$CONTAINER_NAME"
