#!/bin/sh
# Starts Pier Server on Linux and Mac. Press Ctrl+C to stop it.
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then
  echo "Node.js is missing. Get it from https://nodejs.org (version 24)."
  exit 1
fi
command -v ffmpeg >/dev/null || echo "ffmpeg is missing, so many videos will not play."
{ [ -d node_modules/ws ] && [ -d node_modules/webtorrent ]; } || npm ci --omit=dev --omit=optional --ignore-scripts --no-fund --no-audit
exec node src/main.js
