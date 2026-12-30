/**
 * One-shot repair for production databases where a Prisma migration was
 * recorded as failed/incomplete (P3009) and then removed from the repo.
 *
 * Runs at container start (see start.sh) BEFORE `prisma migrate deploy`.
 * It is fully idempotent and never blocks startup:
 *
 *  0. Baselines existing databases: a production DB may have been recorded
 *     under an older init migration name (e.g. `20261222000000_init`) while
 *     the repo now ships `20260624_init`. Without this, `migrate deploy`
 *     re-runs the init SQL, fails with "type Role already exists", and blocks
 *     all newer migrations (like `Business.menuAccess`), breaking every login.
 *  1. Deletes unresolved incomplete rows from `_prisma_migrations` so
 *     `migrate deploy` stops failing with P3009 ("migration is not resolved yet").
 *  2. Ensures the `USER` value exists in the `Role` enum (new signups use it).
 *  3. Ensures the `Business.whatsappConnectionMode` column + index exist
 *     (missing column breaks EVERY query that includes the user's business,
 *     including Google login — P2022).
 *  3c. Ensures `Business.menuAccess` exists (same P2022 login impact).
 *  4. Ensures `User.role` column default is USER.
 *
 * NOTE: This package is ESM ("type": "module"), so this file MUST use
 * import syntax — CommonJS require() crashes with ReferenceError here.
 */
import { execFileSync } from 'child_process';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const INIT_MIGRATION = '20260624_init';

async function baseSchemaExists() {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT to_regclass('public."User"')::text AS "userTable", to_regclass('public."Business"')::text AS "businessTable"`
    );
    return Boolean(rows?.[0]?.userTable && rows?.[0]?.businessTable);
  } catch (e) {
    console.log(`[fix-migrations] Could not inspect base tables: ${e.message}`);
    return false;
  }
}

async function main() {
  // 0. Baseline existing databases where the base schema already exists but
  //    the init migration is missing or recorded under a legacy name.
  try {
    const appliedInit = await prisma.$queryRawUnsafe(
      `SELECT 1 AS found FROM "_prisma_migrations" WHERE migration_name = $1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL LIMIT 1`,
      INIT_MIGRATION
    );
    if (appliedInit.length === 0 && (await baseSchemaExists())) {
      console.log(`[fix-migrations] Base schema exists — marking ${INIT_MIGRATION} as applied`);
      execFileSync('npx', ['prisma', 'migrate', 'resolve', '--applied', INIT_MIGRATION], {
        stdio: 'inherit',
        env: process.env,
      });
      console.log(`[fix-migrations] ${INIT_MIGRATION} marked as applied`);
    }
  } catch (e) {
    console.log(`[fix-migrations] Baseline note: ${e.message}`);
  }

  // 1. Clear unresolved incomplete migration records that block
  //    `prisma migrate deploy`. Already rolled-back rows are ignored.
  let failed = [];
  try {
    failed = await prisma.$queryRawUnsafe(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL'
    );
  } catch (e) {
    console.log(`[fix-migrations] Could not read _prisma_migrations: ${e.message}`);
  }

  for (const row of failed) {
    try {
      await prisma.$executeRawUnsafe(
        'DELETE FROM _prisma_migrations WHERE migration_name = $1',
        row.migration_name
      );
      console.log(`[fix-migrations] Removed incomplete migration record: ${row.migration_name}`);
    } catch (e) {
      console.log(`[fix-migrations] Could not remove ${row.migration_name}: ${e.message}`);
    }
  }

  // 2. Ensure Role enum contains USER (idempotent; no-op if it already exists)
  try {
    await prisma.$executeRawUnsafe(`ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'USER'`);
    console.log('[fix-migrations] Role enum: USER ensured');
  } catch (e) {
    console.log(`[fix-migrations] Role enum note: ${e.message}`);
  }

  // 3. Ensure Business.whatsappConnectionMode column exists (idempotent).
  //    Without this column every Prisma query including Business fails (P2022),
  //    which breaks Google login and any authed session lookup.
  try {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "whatsappConnectionMode" VARCHAR(255) DEFAULT 'meta'`
    );
    console.log('[fix-migrations] Business.whatsappConnectionMode ensured');
  } catch (e) {
    console.log(`[fix-migrations] Column note: ${e.message}`);
  }

  // 3b. Index from the original migration (idempotent)
  try {
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "Business_whatsappConnectionMode_idx" ON "Business"("whatsappConnectionMode")`
    );
  } catch (e) {
    console.log(`[fix-migrations] Index note: ${e.message}`);
  }

  // 3c. Ensure Business.menuAccess column exists (idempotent).
  //     Missing column breaks every Prisma query including Business (P2022)
  //     and therefore blocks all logins, including Google sign-in.
  try {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "menuAccess" JSONB`
    );
    console.log('[fix-migrations] Business.menuAccess ensured');
  } catch (e) {
    console.log(`[fix-migrations] menuAccess note: ${e.message}`);
  }

  // 4. Ensure User.role column default is USER (matches schema.prisma @default(USER))
  try {
    await prisma.$executeRawUnsafe(`ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'USER'`);
    console.log('[fix-migrations] User.role default set to USER');
  } catch (e) {
    console.log(`[fix-migrations] User.role default note: ${e.message}`);
  }
}

main()
  .catch((e) => {
    // Never fail the container startup because of the repair step
    console.error(`[fix-migrations] Unexpected error: ${e.message}`);
  })
  .finally(() => prisma.$disconnect());
