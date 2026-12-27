#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> Building standalone documentation"
npm --prefix frontend run build:docs

REMOTE="$(git remote get-url origin)"
TMP_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

cp -R frontend/docs-build/. "$TMP_DIR/"

git -C "$TMP_DIR" init -b gh-pages
git -C "$TMP_DIR" config user.name "$(git config --get user.name || echo "Sibita Docs Deployer")"
git -C "$TMP_DIR" config user.email "$(git config --get user.email || echo "docs@sibita.local")"
git -C "$TMP_DIR" add -A
git -C "$TMP_DIR" commit -m "Deploy Sibita documentation"
git -C "$TMP_DIR" remote add origin "$REMOTE"

EXTRAHEADER="$(git -C "$ROOT" config --local --get http.https://github.com/.extraheader || true)"
if [ -n "$EXTRAHEADER" ]; then
  git -C "$TMP_DIR" config --local http.https://github.com/.extraheader "$EXTRAHEADER"
fi

git -C "$TMP_DIR" push --force origin gh-pages

echo "==> Documentation pushed to the gh-pages branch"
