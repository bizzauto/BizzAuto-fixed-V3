#!/bin/sh
# Startup script - repairs migration state, applies migrations, then starts server
set -e

# If REDIS_URL exists but has NO password (no @ sign), treat it as unauthenticated
if [ -n "$REDIS_URL" ] && echo "$REDIS_URL" | grep -qE '^redis://[^@]*$'; then
  echo "WARNING: REDIS_URL has no password - clearing it to prevent NOAUTH errors"
  unset REDIS_URL
fi

# Build REDIS_URL only if not already set
# IMPORTANT: Only build URL WITH auth. Never connect without password.
if [ -z "$REDIS_URL" ]; then
  if [ -n "$REDIS_PASSWORD" ]; then
    host="${REDIS_HOST:-coolify-redis}"
    port="${REDIS_PORT:-6379}"
    export REDIS_URL="redis://:${REDIS_PASSWORD}@${host}:${port}"
    echo "Configured Redis at ${host}:${port} with password"
  else
    echo "No REDIS_URL or REDIS_PASSWORD set - Redis will be disabled"
    unset REDIS_HOST 2>/dev/null || true
  fi
fi

echo "Redis URL configured: $([ -n "$REDIS_URL" ] && echo 'YES' || echo 'NO')"
echo "Running Prisma generate + migrations..."
# Prisma generate is already done during Docker build (RUN step)
# Only retry if .prisma/client is missing (e.g. volume mount overwrote node_modules)
if [ ! -f node_modules/.prisma/client/index.js ]; then
  echo "Prisma client missing, regenerating..."
  npx prisma generate 2>&1 || echo "Warning: Prisma generate failed, continuing..."
else
  echo "Prisma client already generated, skipping."
fi

# Repair any incomplete/failed migration records (P3009) and ensure schema
# prerequisites (Role.USER enum value, whatsappConnectionMode column) exist.
# This is idempotent and must never block startup.
echo "Repairing pending migration state..."
node scripts/fix-pending-migrations.js 2>&1 || echo "Warning: migration repair failed, continuing..."

timeout 60 npx prisma migrate deploy 2>&1 || echo "Warning: Prisma migrate deploy failed or timed out, continuing..."

echo "Starting server..."
exec node dist/server/index.js
