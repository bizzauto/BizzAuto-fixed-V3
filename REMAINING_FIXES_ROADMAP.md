# BizzAuto — Remaining Fixes Roadmap (post-Critical/High)

Last updated: 2026-12-28

Critical (`db22d71`) and High (`d2c7e30`) audit fixes are deployed and verified on
`https://bizzautoai.com`. This file tracks the safe follow-up batch already done and
the remaining Medium/Low + infrastructure items. It is written so another agent can
pick up each item independently without re-reading the full history.

## Already done in the follow-up batches (`bab2e9c` + current tests/CI batch)

- Fixed `src/server/services/redis.service.ts` shutdown (`destroy()` → `disconnect()` for ioredis).
- Fixed server typecheck errors in `src/server/routes/indiamart-email.ts` (`simpleParser(stream as any)`).
  `npx tsc --noEmit -p tsconfig.server.json` is now clean.
- Production error handler no longer leaks raw 5xx error messages (`Internal Server Error`),
  while 4xx/custom `err.expose` messages stay intact.
- Added npm scripts: `typecheck`, `test`, `test:ci`.
- Repaired stale Jest expectations and test type refs:
  - `tests/whatsapp-send-router.test.ts` (`meta_configured` → `preferred_meta`)
  - `tests/evolution-api.service.test.ts` (encrypted API key in saved config)
  - `tests/auth-e2e.test.ts` (`OWNER` → `USER` registration role, `/// <reference types="jest" />`)
  - `tests/whatsapp-connection.test.tsx` and `tests/feature-pages-core.test.tsx` updated to the
    current Meta OAuth / Evolution connection UI and CRM header. All 22 suites / 451 tests pass.
- Added `src/types/nodemailer.d.ts` (no official types installed) so `tsconfig.jest.json` is clean.
- Bounded request bodies: global JSON/urlencoded limit is now `2mb`; routes that legitimately
  carry base64 images/documents (AI, settings, business, agency, white-label, ecommerce, store,
  CA copilot, documents, posters, posts, WhatsApp, Instagram, contacts, leads) use a separate
  `10mb` JSON parser mounted before the global one.
- `CORS_ORIGIN` now supports a comma-separated allow-list (exact origin match, trailing slash
  normalized); requests without an `Origin` header (same-origin/webhooks) remain allowed.
- Standardized `.github/workflows/ci-cd.yml` on Node 22 to match `ci.yml`, `deploy.yml`, and Dockerfile.
- Fixed `CI` workflow Docker job: Trivy now scans the locally built image
  (`load: true` + lowercase metadata tag instead of an uppercase, never-pushed
  registry ref), job grants `security-events: write` for the SARIF upload,
  scan is report-only (`exit-code: 0`), and upload-sarif bumped v3 → v4.
- Fixed `Build, Test & Deploy` workflow: removed the broken duplicate
  `deploy` job (nonexistent `COOLIFY_WEBHOOK` secret — `deploy.yml` is the
  single deploy path) and the unused `docker` push job (invalid
  `enable={{is_default}}` metadata attribute, multi-arch without QEMU,
  read-only default token; nothing consumes the GHCR image since Coolify
  builds from source). Renamed to "Build & Test".
- Repo hygiene: untracked debug logs/build output/screenshots/temp scripts
  (`build-output*.txt`, `output.txt`, `test-output.txt`, `err.txt`, `gen-*.txt`,
  screenshots, `coolify_response.html`, `data.sql`, `temp_vps_key_clean`, etc.)
  and removed the dead empty `.github/workflows/deploy-data.yml` workflow.

## Remaining items (priority order)

### P1 — Manual / infrastructure (needs Coolify/VPS access, do NOT guess secrets)

1. **Sentry DSN missing on VPS**
   - Set `SENTRY_DSN` in Coolify → app environment variables, redeploy, trigger a test error.
   - Acceptance: Sentry dashboard receives event; app still healthy.

2. **n8n main container crash-loop (`n8n-my3xmxaxe2i6ju4dkngipjjj`)**
   - Symptom: `NOAUTH Authentication required` on Redis; worker + task-runners are healthy.
   - Compare n8n's Redis/queue env (`QUEUE_BULL_REDIS_HOST`, `QUEUE_BULL_REDIS_PORT`,
     `QUEUE_BULL_REDIS_PASSWORD` / `REDIS_PASSWORD`) with `bizzauto-redis` password.
   - Fix in Coolify env (do not edit containers directly) and restart only n8n main.
   - Acceptance: `docker ps` shows `Up ... (healthy)` for main n8n; UI/API reachable.

3. **Evolution API crash-loop (`api-lkzxf8qojed7oc5qx6oreccv`)**
   - Symptom: Prisma `P1000 Authentication failed` against PostgreSQL.
   - Verify `EVOLUTION_DATABASE_URL` user/password/database against `bizzauto-db`
     (or create dedicated evolution role/DB with matching `search_path=evolution`).
   - Fix Coolify env and restart Evolution; confirm health and WhatsApp instances load.
   - Acceptance: container `healthy`, `/manager` reachable, existing instances listed.

4. **App container memory limit**
   - Currently unset (`mem=0`); app is small (~155 MiB observed) but one runaway
     workflow could pressure the 8 GB VPS (no swap).
   - Set a memory limit in Coolify resource config (recommend 1536–2048 MB) or
     `docker update --memory 2g --memory-swap 2g <app-container>`.
   - Acceptance: `docker inspect` shows limit; app remains healthy under normal traffic.

5. **Live browser smoke test after CSP tightening**
   - Hard-refresh `https://bizzautoai.com` with DevTools Console open.
   - Check: login (password + Google), Razorpay checkout, service worker updates,
     dashboard API calls. No CSP violation should appear.
   - If Razorpay/Google/Apple needs another origin, add it explicitly to the relevant
     directive in `src/server/middleware/security.ts` (never add `'unsafe-inline'` to `script-src`).

### P2 — Code quality / medium findings

6. **TLS certificate verification disabled in several places**
   - Files using `rejectUnauthorized: false`:
     - `src/server/services/email.service.ts` (SMTP, two transports)
     - `src/server/services/email-lead.service.ts`
     - `src/server/services/gmail-imap.service.ts`
     - `src/server/services/indiamart-email.service.ts`
     - `src/server/routes/indiamart-email.ts`
     - `src/server/routes/automation.ts` (n8n HTTPS agent)
   - First verify each remote endpoint serves a valid public cert (`openssl s_client -connect host:port`).
     External SMTP/IMAP providers normally do.
   - Replace hardcoded `false` with `process.env.ALLOW_INSECURE_TLS === 'true'` (default secure),
     or install correct CA/self-signed cert where needed (likely internal n8n).
   - Acceptance: email send, IndiaMART email sync, and n8n automation still work;
     default env verifies TLS.

7. **Dependency vulnerabilities (`npm audit --omit=dev`)**
   - Remaining: 12 prod advisories (6 high, 6 moderate) requiring major upgrades:
     `sharp`, `zod` (v4), `exceljs`, `xlsx` (no patched 0.18.x — replace or use
     official CDN build), `bullmq`.
   - Work in a separate branch: one dependency per commit, run `npm run build`,
     `npm run test:ci`, and smoke-test affected features (image resize/upload,
     Zod validation, Excel export/import, queues/workers).
   - Do NOT bulk-upgrade in one deploy.

### P3 — Low / housekeeping

8. **Backup verification**
   - Confirm encrypted Google Drive DB backup sidecar is running; perform a test
     restore from the latest dump into a scratch DB before relying on it.

9. **Remaining one-off scripts / docs**
    - `scripts/fix-*.cjs`, `fix-*.cjs`, etc. are historical patch scripts; remove or
      move to `scripts/archive/` once no longer needed.
    - Root has many older setup guides; keep one canonical deployment doc and archive
      the rest to reduce accidental secret-format confusion.

## Quick verification commands

```bash
# Local
npx tsc --noEmit
npx tsc --noEmit -p tsconfig.server.json
npx jest tests/audit-middleware.test.ts tests/whatsapp-send-router.test.ts tests/evolution-api.service.test.ts tests/auth-e2e.test.ts --forceExit
npm run build

# Live
curl -sS https://bizzautoai.com/health
curl -sS https://bizzautoai.com/health/ready
curl -sSI https://bizzautoai.com/ | grep -i content-security-policy
```

## Production SSH reference (do not commit keys)

```powershell
ssh -i $env:USERPROFILE\.ssh\opencode_temp -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=no root@87.76.169.116
```

## Safety rules for the next agent

- Never commit `.env`, `*.key`, `temp_vps_key*`, `bizzauto-new-key*`, or dump files.
- Make infra changes via Coolify env/UI, not by editing containers in place.
- Push to `main` triggers Coolify auto-deploy; wait for "Deploy to Production"
  workflow success and verify `/health/ready` + container health before calling done.
- Do not add `'unsafe-inline'` back to production `script-src`.
