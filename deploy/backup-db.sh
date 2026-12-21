#!/usr/bin/env sh
# Daily PostgreSQL backup with 14-day retention (TDD §10.4)
# Recommended cron (02:30 WITA / 18:30 UTC):
# 30 18 * * * /path/to/repo/deploy/backup-db.sh

set -eu
STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"

docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-coffeecue}" "${POSTGRES_DB:-coffeecue}" \
  | gzip > "${BACKUP_DIR}/coffeecue-${STAMP}.sql.gz"

# Retain last 14 days
find "$BACKUP_DIR" -name "coffeecue-*.sql.gz" -mtime +14 -delete
echo "Backup complete: ${BACKUP_DIR}/coffeecue-${STAMP}.sql.gz"
