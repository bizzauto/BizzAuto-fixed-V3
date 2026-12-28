# BizzAuto Database Backup → Google Drive

Automated daily PostgreSQL backup for the production DB, stored encrypted in
Google Drive (`BizzAuto-Backups/` folder) via rclone.

Runs as a **separate Coolify service** (same project as the app + Postgres, so it
reaches the DB over the internal Docker network — the DB port never needs to be
exposed to the internet).

## What it does

```
Daily at 20:30 UTC (= 02:00 IST)
  → pg_dump (schema + data, --clean --if-exists)
  → gzip            (~5-10x smaller)
  → GPG AES256      (encrypted with BACKUP_PASSPHRASE)
  → rclone upload   (Google Drive, trash disabled)
  → prune           (7 daily + 28d weekly + 365d monthly copies)
```

Drive layout:

```
BizzAuto-Backups/
  daily/    bizzauto_YYYYMMDD_HHMMSS.sql.gz.gpg   (last 7 days)
  weekly/   same file copied at 02:00 daily        (last 28 days)
  monthly/  same file copied at 02:00 daily        (last 365 days)
```

## Required environment variables (Coolify service)

| Var | Value | Notes |
|---|---|---|
| `DATABASE_URL` | same as the app service | copied from the app's env |
| `RCLONE_CONFIG_B64` | base64 of your `rclone.conf` | generated on the PC: `certutil`/PowerShell one-liner below |
| `BACKUP_PASSPHRASE` | random secret | GPG key for backups; **store it somewhere safe — losing it = losing backups** |

Optional (defaults shown):

| Var | Default | Notes |
|---|---|---|
| `BACKUP_AT_UTC` | `20:30` | daily run time (UTC). 20:30 UTC = 02:00 IST |
| `BACKUP_REMOTE` | `gdrive` | must match the remote name in rclone.conf |
| `BACKUP_DIR_NAME` | `BizzAuto-Backups` | Drive folder |
| `DAILY_KEEP_H` | `168` | 7 days |
| `WEEKLY_KEEP_H` | `672` | 28 days |
| `MONTHLY_KEEP_H` | `8760` | 365 days |
| `RUN_ON_START` | `false` | `true` = also run once immediately at container start |
| `RUN_ONCE` | `false` | `true` = run once and exit (testing) |

### Generate `RCLONE_CONFIG_B64` (on your PC, after `rclone config`)

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:APPDATA\rclone\rclone.conf"))
```

Copy the output — that single line is what goes into Coolify env.

## Deploy (Coolify dashboard — no SSH needed)

1. Coolify → your project → **New Resource** → **Public/Private Repository**
   (your GitHub repo) → Branch `main`.
2. Build pack: **Dockerfile** → Dockerfile location: `backup/Dockerfile`.
3. Name: `db-backup`.
4. Environment variables: add the 3 required ones (table above).
5. First deploy: set `RUN_ON_START=true` so you immediately see a backup run
   in the logs. Look for `BACKUP COMPLETE`.
6. After it succeeds, change `RUN_ON_START` back to `false` (or remove it) and
   redeploy. Container then sleeps until the next 02:00 IST slot.
7. Verify in Drive: `bizzautoai.com` Drive → `BizzAuto-Backups/daily/` should
   show today's file.

> **Postgres version mismatch?** If logs show `server version X, pg_dump
> supports up to ...`, edit `backup/Dockerfile` → `ARG POSTGRES_TAG=17-alpine`
> to match your Coolify Postgres service image tag (e.g. `16-alpine`).

## Restore (disaster recovery)

1. Download the newest file from Drive (PC):
   ```powershell
   rclone lsl gdrive:BizzAuto-Backups\daily          # list
   rclone copy gdrive:BizzAuto-Backups\daily\bizzauto_XXXX.sql.gz.gpg .
   ```
2. Decrypt + restore:
   ```powershell
   gpg --decrypt bizzauto_XXXX.sql.gz.gpg | gunzip > db.sql
   ```
   (needs Gpg4win on PC, or do it inside any `postgres` container on the VPS)
3. Apply to a fresh DB:
   ```bash
   psql "$DATABASE_URL" -f db.sql
   ```
   The dump contains `DROP ... IF EXISTS` + `CREATE`, so restoring into an
   existing database replaces its contents. **Test a restore once a quarter** —
   an untested backup is not a backup.

## Security notes

- Backups are **encrypted before upload** — Google sees only ciphertext.
- `BACKUP_PASSPHRASE` lives only in Coolify env. If it leaks, rotate it (old
  backups become unreadable — keep the old passphrase noted until they expire).
- The rclone token in `RCLONE_CONFIG_B64` grants access to that Drive account.
  Never commit `rclone.conf` to git.
