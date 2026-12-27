-- Regular signed-in users get their own role instead of being treated as OWNER.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'USER';

-- New accounts default to USER; OWNER is only granted explicitly.
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'USER';
