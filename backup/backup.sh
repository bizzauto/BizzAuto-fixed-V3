#!/bin/sh
# ============================================================
# BizzAuto automated DB backup -> Google Drive
# Runs inside a long-lived container (Coolify service).
#
# Required env:
#   DATABASE_URL        postgres connection string
#   RCLONE_CONFIG_B64   base64 of rclone.conf (preferred) OR
#   RCLONE_CONFIG       raw rclone.conf contents
#   BACKUP_PASSPHRASE   GPG passphrase for encrypting backups
#
# Optional env:
#   BACKUP_AT_UTC       daily run time "HH:MM" UTC (default 20:30 = 02:00 IST)
#   BACKUP_REMOTE       rclone remote name (default gdrive)
#   BACKUP_DIR_NAME     folder on Drive (default BizzAuto-Backups)
#   DAILY_KEEP_H        keep daily copies for N hours (default 168 = 7d)
#   WEEKLY_KEEP_H       keep weekly copies for N hours (default 672 = 28d)
#   MONTHLY_KEEP_H      keep monthly copies for N hours (default 8760 = 365d)
#   RUN_ON_START        true = also run once at container start
#   RUN_ONCE            true = run once and exit (for testing)
# ============================================================
set -eu

: "${DATABASE_URL:?ERROR: DATABASE_URL not set}"
: "${BACKUP_PASSPHRASE:?ERROR: BACKUP_PASSPHRASE not set}"

BACKUP_REMOTE="${BACKUP_REMOTE:-gdrive}"
BACKUP_DIR_NAME="${BACKUP_DIR_NAME:-BizzAuto-Backups}"
BACKUP_AT_UTC="${BACKUP_AT_UTC:-20:30}"
DAILY_KEEP_H="${DAILY_KEEP_H:-168}"
WEEKLY_KEEP_H="${WEEKLY_KEEP_H:-672}"
MONTHLY_KEEP_H="${MONTHLY_KEEP_H:-8760}"

log() { echo "[$(date -u '+%Y-%m-%d %H:%M:%S')] $*"; }

# --- rclone config -------------------------------------------------
mkdir -p /root/.config/rclone
if [ -n "${RCLONE_CONFIG_B64:-}" ]; then
  printf '%s' "$RCLONE_CONFIG_B64" | base64 -d > /root/.config/rclone/rclone.conf
  chmod 600 /root/.config/rclone/rclone.conf
  log "rclone config loaded from RCLONE_CONFIG_B64"
elif [ -n "${RCLONE_CONFIG:-}" ]; then
  printf '%s' "$RCLONE_CONFIG" > /root/.config/rclone/rclone.conf
  chmod 600 /root/.config/rclone/rclone.conf
  log "rclone config loaded from RCLONE_CONFIG"
else
  log "ERROR: neither RCLONE_CONFIG_B64 nor RCLONE_CONFIG is set"
  exit 1
fi

RCLONE_FLAGS="--drive-use-trash=false --low-level-retries 5"

# --- Drive sanity check + folder setup ------------------------------
log "Checking Google Drive connection (remote: $BACKUP_REMOTE)..."
if rclone lsd "$BACKUP_REMOTE:" $RCLONE_FLAGS >/dev/null 2>&1; then
  log "Drive connection OK"
else
  log "WARNING: cannot list Drive root - check rclone config/token"
fi
rclone mkdir "$BACKUP_REMOTE:$BACKUP_DIR_NAME" $RCLONE_FLAGS >/dev/null 2>&1 || true
for sub in daily weekly monthly; do
  rclone mkdir "$BACKUP_REMOTE:$BACKUP_DIR_NAME/$sub" $RCLONE_FLAGS >/dev/null 2>&1 || true
done

# --- one backup run --------------------------------------------------
run_backup() {
  ts=$(date -u +%Y%m%d_%H%M%S)
  name="bizzauto_${ts}.sql.gz.gpg"
  tmp=$(mktemp -d)
  base="$tmp/$name"

  log "Dumping database..."
  if ! pg_dump "$DATABASE_URL" --no-owner --no-privileges --clean --if-exists | gzip > "$base"; then
    log "ERROR: pg_dump failed (hint: server version newer than pg_dump? change POSTGRES_TAG in backup/Dockerfile)"
    rm -rf "$tmp"
    return 1
  fi
  if [ ! -s "$base" ]; then
    log "ERROR: dump is empty - aborting, nothing uploaded"
    rm -rf "$tmp"
    return 1
  fi
  log "Dump size: $(du -h "$base" | cut -f1)"

  log "Encrypting (AES256)..."
  gpg --batch --yes --symmetric --cipher-algo AES256 \
      --passphrase "$BACKUP_PASSPHRASE" --output "$base.gpg" "$base" 2>/dev/null
  rm -f "$base"

  log "Uploading to Drive ($BACKUP_REMOTE:$BACKUP_DIR_NAME)..."
  for sub in daily weekly monthly; do
    rclone copyto "$base.gpg" "$BACKUP_REMOTE:$BACKUP_DIR_NAME/$sub/$name" $RCLONE_FLAGS
  done

  if rclone lsl "$BACKUP_REMOTE:$BACKUP_DIR_NAME/daily/$name" $RCLONE_FLAGS >/dev/null 2>&1; then
    log "Upload verified: daily/$name"
  else
    log "ERROR: uploaded file not found on Drive!"
    rm -rf "$tmp"
    return 1
  fi

  log "Pruning old backups (daily>${DAILY_KEEP_H}h, weekly>${WEEKLY_KEEP_H}h, monthly>${MONTHLY_KEEP_H}h)..."
  rclone delete "$BACKUP_REMOTE:$BACKUP_DIR_NAME/daily"   --max-age "${DAILY_KEEP_H}h" $RCLONE_FLAGS || true
  rclone delete "$BACKUP_REMOTE:$BACKUP_DIR_NAME/weekly"  --max-age "${WEEKLY_KEEP_H}h" $RCLONE_FLAGS || true
  rclone delete "$BACKUP_REMOTE:$BACKUP_DIR_NAME/monthly" --max-age "${MONTHLY_KEEP_H}h" $RCLONE_FLAGS || true

  rm -rf "$tmp"
  log "BACKUP COMPLETE: $name"
}

# --- entrypoint -------------------------------------------------------
if [ "${RUN_ONCE:-false}" = "true" ]; then
  run_backup
  log "RUN_ONCE=true - exiting."
  exit $?
fi

if [ "${RUN_ON_START:-false}" = "true" ]; then
  run_backup || log "Start-up backup failed - continuing with schedule"
fi

while true; do
  today=$(date -u +%F)
  target=$(date -u -d "$today $BACKUP_AT_UTC" +%s)
  now=$(date -u +%s)
  if [ "$target" -le "$now" ]; then
    target=$((target + 86400))
  fi
  wait_s=$((target - now))
  log "Next backup in ~$((wait_s / 3600))h $(( (wait_s % 3600) / 60 ))m (daily at $BACKUP_AT_UTC UTC; 20:30 UTC = 02:00 IST)"
  sleep "$wait_s"
  run_backup || log "Backup run failed - will retry at next scheduled time"
done
