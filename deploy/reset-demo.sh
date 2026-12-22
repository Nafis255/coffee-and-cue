#!/usr/bin/env sh
# Nightly Demo Reset at 03:00 WITA (19:00 UTC) — TDD §10
# Recommended cron (only when DEMO_MODE=true):
# 0 19 * * * /path/to/repo/deploy/reset-demo.sh

set -eu
echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Starting Coffee & Cue demo database reset..."
docker compose exec -T api node apps/api/dist/reset-demo.js
echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Demo reset complete."
