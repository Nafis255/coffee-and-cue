#!/usr/bin/env sh
# Daily PostgreSQL backup with integrity verification, optional AES-256 encryption,
# optional off-site Cloudflare R2 / AWS S3 upload, and 14-day local retention (TDD §10.4).
# Recommended cron (02:30 WITA / 18:30 UTC):
#   30 18 * * * /path/to/repo/deploy/backup-db.sh

set -eu

STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

RAW_FILE="${BACKUP_DIR}/coffeecue-${STAMP}.sql.gz"
FINAL_FILE="$RAW_FILE"

docker compose exec -T postgres pg_dump \
  --no-owner \
  --no-acl \
  -U "${POSTGRES_USER:-coffeecue}" \
  "${POSTGRES_DB:-coffeecue}" \
  | gzip -9 > "$RAW_FILE"

# Verify non-empty gzip archive
if [ ! -s "$RAW_FILE" ] || ! gzip -t "$RAW_FILE"; then
  echo "ERROR: Backup archive is empty or corrupted: $RAW_FILE" >&2
  rm -f "$RAW_FILE"
  exit 1
fi

# Optional AES-256-CBC encryption for off-site compliance
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  ENC_FILE="${RAW_FILE}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -salt \
    -in "$RAW_FILE" \
    -out "$ENC_FILE" \
    -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "$RAW_FILE"
  FINAL_FILE="$ENC_FILE"
fi

# Generate SHA-256 checksum sidecar
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$FINAL_FILE" > "${FINAL_FILE}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$FINAL_FILE" > "${FINAL_FILE}.sha256"
fi

# Optional off-site upload to Cloudflare R2 / AWS S3 / MinIO
if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  PREFIX="${BACKUP_S3_PREFIX:-coffeecue-backups}"
  DEST_KEY="${PREFIX}/$(basename "$FINAL_FILE")"
  if command -v aws >/dev/null 2>&1; then
    if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
      aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 cp "$FINAL_FILE" "s3://${BACKUP_S3_BUCKET}/${DEST_KEY}"
    else
      aws s3 cp "$FINAL_FILE" "s3://${BACKUP_S3_BUCKET}/${DEST_KEY}"
    fi
    echo "Off-site S3/R2 upload complete: s3://${BACKUP_S3_BUCKET}/${DEST_KEY}"
  elif command -v rclone >/dev/null 2>&1; then
    rclone copyto "$FINAL_FILE" "${BACKUP_RCLONE_REMOTE:-r2}:${BACKUP_S3_BUCKET}/${DEST_KEY}"
    echo "Off-site rclone upload complete: ${BACKUP_S3_BUCKET}/${DEST_KEY}"
  else
    echo "WARNING: BACKUP_S3_BUCKET is set but neither 'aws' nor 'rclone' CLI is installed." >&2
    exit 1
  fi
fi

# Retain last N days locally
find "$BACKUP_DIR" -name "coffeecue-*.sql.gz*" -mtime "+${RETENTION_DAYS}" -delete
echo "Backup complete: $FINAL_FILE"
