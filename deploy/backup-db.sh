#!/usr/bin/env bash
# Daily PostgreSQL backup with integrity verification, AES-256 encryption,
# fail-closed off-site Cloudflare R2 / AWS S3 upload, and local retention (TDD §10.4).
# Recommended cron (02:30 WITA / 18:30 UTC):
#   30 18 * * * /path/to/repo/deploy/backup-db.sh

set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

# Load ${REPO_ROOT}/.env safely when invoked from cron without pre-exported environment variables (V3-CRIT-05)
ENV_FILE="${BACKUP_ENV_FILE:-${REPO_ROOT}/.env}"
if [ -f "$ENV_FILE" ]; then
  while IFS= read -r raw_line || [ -n "$raw_line" ]; do
    line="${raw_line%$'\r'}"
    case "$line" in
      ''|'#'*) continue ;;
    esac
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      if [[ "$val" =~ ^\"(.*)\"$ ]] || [[ "$val" =~ ^\'(.*)\'$ ]]; then
        val="${BASH_REMATCH[1]}"
      fi
      if [ -z "${!key+x}" ]; then
        export "${key}=${val}"
      fi
    fi
  done < "$ENV_FILE"
fi

STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_DIR="${BACKUP_DIR:-${REPO_ROOT}/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

RAW_FILE="${BACKUP_DIR}/coffeecue-${STAMP}.sql.gz"
ENC_FILE=""
FINAL_FILE=""

cleanup() {
  if [ -n "${RAW_FILE:-}" ] && [ "$RAW_FILE" != "${FINAL_FILE:-}" ]; then
    rm -f "$RAW_FILE"
  fi
  if [ -n "${ENC_FILE:-}" ] && [ "$ENC_FILE" != "${FINAL_FILE:-}" ]; then
    rm -f "$ENC_FILE"
  fi
}
trap cleanup EXIT

# Fail closed when off-site backups are required in production (blocks silent local-only cron dumps)
if [ "${BACKUP_REQUIRE_OFFSITE:-false}" = "true" ]; then
  if [ -z "${BACKUP_S3_BUCKET:-}" ] || [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
    echo "ERROR: BACKUP_REQUIRE_OFFSITE=true requires both BACKUP_S3_BUCKET and BACKUP_ENCRYPTION_KEY." >&2
    exit 1
  fi
fi

# Fail closed before dumping if off-site upload is configured without encryption
if [ -n "${BACKUP_S3_BUCKET:-}" ] && [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "ERROR: BACKUP_S3_BUCKET requires BACKUP_ENCRYPTION_KEY (refusing plaintext off-site upload)." >&2
  exit 1
fi

docker compose exec -T postgres pg_dump \
  --no-owner \
  --no-acl \
  -U "${POSTGRES_USER:-coffeecue}" \
  "${POSTGRES_DB:-coffeecue}" \
  | gzip -9 > "$RAW_FILE"

# Verify non-empty gzip archive AND non-empty decompressed SQL payload (blocks 20-byte empty gzip)
if [ ! -s "$RAW_FILE" ] || ! gzip -t "$RAW_FILE"; then
  echo "ERROR: Backup archive is empty or corrupted: $RAW_FILE" >&2
  exit 1
fi
if [ "$(gzip -dc "$RAW_FILE" | head -c 1 | wc -c)" -eq 0 ]; then
  echo "ERROR: Decompressed SQL dump is empty: $RAW_FILE" >&2
  exit 1
fi

# AES-256-CBC encryption with PBKDF2 when BACKUP_ENCRYPTION_KEY is provided
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  ENC_FILE="${RAW_FILE}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt \
    -in "$RAW_FILE" \
    -out "$ENC_FILE" \
    -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "$RAW_FILE"
  FINAL_FILE="$ENC_FILE"
else
  FINAL_FILE="$RAW_FILE"
fi

# Generate SHA-256 checksum sidecar
CHECKSUM_FILE="${FINAL_FILE}.sha256"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$FINAL_FILE" > "$CHECKSUM_FILE"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$FINAL_FILE" > "$CHECKSUM_FILE"
fi

# Off-site upload to Cloudflare R2 / AWS S3 / MinIO (always encrypted + sidecar)
if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  PREFIX="${BACKUP_S3_PREFIX:-coffeecue-backups}"
  DEST_KEY="${PREFIX}/$(basename "$FINAL_FILE")"
  if command -v aws >/dev/null 2>&1; then
    AWS_ARGS=()
    if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
      AWS_ARGS+=(--endpoint-url "$BACKUP_S3_ENDPOINT")
    fi
    aws "${AWS_ARGS[@]}" s3 cp --sse AES256 "$FINAL_FILE" "s3://${BACKUP_S3_BUCKET}/${DEST_KEY}"
    if [ -f "$CHECKSUM_FILE" ]; then
      aws "${AWS_ARGS[@]}" s3 cp --sse AES256 "$CHECKSUM_FILE" "s3://${BACKUP_S3_BUCKET}/${DEST_KEY}.sha256"
    fi
    echo "Off-site S3/R2 upload complete: s3://${BACKUP_S3_BUCKET}/${DEST_KEY}"
  elif command -v rclone >/dev/null 2>&1; then
    rclone copyto "$FINAL_FILE" "${BACKUP_RCLONE_REMOTE:-r2}:${BACKUP_S3_BUCKET}/${DEST_KEY}"
    if [ -f "$CHECKSUM_FILE" ]; then
      rclone copyto "$CHECKSUM_FILE" "${BACKUP_RCLONE_REMOTE:-r2}:${BACKUP_S3_BUCKET}/${DEST_KEY}.sha256"
    fi
    echo "Off-site rclone upload complete: ${BACKUP_S3_BUCKET}/${DEST_KEY}"
  else
    echo "ERROR: BACKUP_S3_BUCKET is set but neither 'aws' nor 'rclone' CLI is installed." >&2
    exit 1
  fi
fi

# Retain last N days locally
find "$BACKUP_DIR" -name "coffeecue-*.sql.gz*" -mtime "+${RETENTION_DAYS}" -delete
echo "Backup complete: $FINAL_FILE"
