#!/usr/bin/env bash
# Starts a throwaway Vite dev server, captures screenshots, then stops the server.
set -u
cd "$(dirname "$0")/.."
OUT="${1:-screenshots}"
PORT="${PORT:-5199}"
npx vite --host 127.0.0.1 --port "$PORT" --strictPort >/tmp/foldtality-vite.log 2>&1 &
VITE_PID=$!
trap 'kill $VITE_PID 2>/dev/null' EXIT
for _ in $(seq 1 60); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT" && break
  sleep 0.5
done
node scripts/screenshots.mjs "http://127.0.0.1:$PORT" "$OUT"
