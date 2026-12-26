#!/usr/bin/env bash
set -euo pipefail

# Runs the 200-VU / 60s benchmark inside a resource-limited Docker container.
# Requires Docker Desktop (or daemon) running, node 20+, sqlite3, and cargo.

MEM_LIMIT="${MEM_LIMIT:-128m}"
CPU_LIMIT="${CPU_LIMIT:-1}"
DURATION="${DURATION:-60}"
VUS="${VUS:-200}"
DB_PATH="/tmp/sibita-docker-bench.db"
FIXTURES="/tmp/bench-fixtures.json"
STATS_CSV="/tmp/docker-bench-stats.csv"
REPORT="/tmp/docker-bench-report.json"

rm -f "$DB_PATH" "$DB_PATH-wal" "$DB_PATH-shm" "$FIXTURES" "$STATS_CSV" "$REPORT"

echo "1/5 Building release seed binary & seeding $DB_PATH..."
(cd backend && cargo run --release --bin seed -- "$DB_PATH")

echo "2/5 Exporting actor fixtures + pre-seeded sessions..."
node scripts/export-fixtures.mjs "$DB_PATH" "$FIXTURES"

echo "3/5 Building single-binary Docker image..."
docker build -t sibita-bench .

echo "4/5 Starting container (memory=$MEM_LIMIT, cpus=$CPU_LIMIT)..."
docker rm -f sibita-bench >/dev/null 2>&1 || true
docker run -d --name sibita-bench \
  --memory="$MEM_LIMIT" --memory-swap="$MEM_LIMIT" --cpus="$CPU_LIMIT" \
  -p 127.0.0.1:8080:8080 \
  -v "$DB_PATH:/data/tickets.db" \
  -e DATABASE_URL=sqlite:/data/tickets.db?mode=rwc \
  -e COOKIE_SECURE=false \
  -e ALLOWED_ORIGINS=http://127.0.0.1:8080 \
  -e TRUST_PROXY_HEADERS=true \
  -e DISCORD_WEBHOOK_URL="" \
  -e APP_INGEST_KEY=bench-key \
  sibita-bench >/dev/null

cleanup() {
  if [[ -n "${STATS_PID:-}" ]]; then kill "$STATS_PID" >/dev/null 2>&1 || true; fi
  echo "Container OOMKilled/ExitCode: $(docker inspect sibita-bench --format '{{.State.OOMKilled}} {{.State.ExitCode}}' 2>/dev/null || echo unknown)"
  docker rm -f sibita-bench >/dev/null 2>&1 || true
}
trap cleanup EXIT

for _ in $(seq 1 40); do
  if curl -sf http://127.0.0.1:8080/health >/dev/null; then break; fi
  sleep 0.25
done

echo "5/5 Sampling docker stats + running $VUS VUs for ${DURATION}s..."
(while true; do
  docker stats --no-stream --format "$(date +%s),{{.CPUPerc}},{{.MemUsage}},{{.MemPerc}}" sibita-bench >> "$STATS_CSV" || break
  sleep 1
done) &
STATS_PID=$!

node scripts/loadtest.mjs --url http://127.0.0.1:8080 --fixtures "$FIXTURES" --vus "$VUS" --duration "$DURATION" --report "$REPORT"
echo "Stats saved to $STATS_CSV; report saved to $REPORT"
