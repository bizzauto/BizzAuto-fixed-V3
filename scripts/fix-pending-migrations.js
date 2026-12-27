/**
 * One-shot repair for production databases where a Prisma migration was
 * recorded as failed/incomplete (P3009) and then removed from the repo.
 *
 * Runs at container start (see start.sh) BEFORE `prisma migrate deploy`.
 * It is fully idempotent and never blocks startup:
 *
 *  1. Deletes incomplete rows from `_prisma_migrations` so `migrate deploy`
 *     stops failing with P3009 ("migration is not resolved yet").
 *  2. Ensures the `USER` value exists in the `Role` enum (new signups use it).
 *  3. Ensures the `Business.whatsappConnectionMode` column + index exist
 *     (missing column breaks EVERY query that includes the user's business,
 *     including Google login — P2022).
 *  4. Ensures `User.role` column default is USER.
 *
 * NOTE: This package is ESM ("type": "module"), so this file MUST use
 * import syntax — CommonJS require() crashes with ReferenceError here.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // 1. Clear incomplete migration records that block `prisma migrate deploy`
  let failed = [];
  try {
    failed = await prisma.$queryRawUnsafe(
      'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL'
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
