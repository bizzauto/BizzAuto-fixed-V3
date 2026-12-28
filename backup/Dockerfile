# ============================================================
# BizzAuto DB Backup sidecar
# pg_dump -> gzip -> GPG(AES256) -> Google Drive (rclone)
# Deploys as its own Coolify service (same project/network as DB)
# ============================================================

# Match this to your Postgres server version (Coolify -> DB service -> image).
# Override at build time: --build-arg POSTGRES_TAG=18-alpine
ARG POSTGRES_TAG=17-alpine
FROM postgres:${POSTGRES_TAG}

RUN apk add --no-cache curl unzip gnupg \
 && curl -fsSL https://github.com/rclone/rclone/releases/download/v1.76.1/rclone-v1.76.1-linux-amd64.zip -o /tmp/rclone.zip \
 && unzip -q /tmp/rclone.zip -d /tmp/rclone \
 && mv /tmp/rclone/rclone-v1.76.1-linux-amd64/rclone /usr/local/bin/rclone \
 && chmod +x /usr/local/bin/rclone \
 && rm -rf /tmp/rclone.zip /tmp/rclone \
 && rclone version | head -1 \
 && pg_dump --version

COPY backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh

CMD ["/usr/local/bin/backup.sh"]
