-- Migration: 20261210150000_membership_role_enum
-- Task: P1-T5 Permissions
--
-- 1. Membership.role: free text -> enum "Role". Aborts (changes nothing) if any row
--    holds a value outside the enum, so bad data is found, never silently rewritten.
-- 2. User.role: made nullable and no longer read by the app (roles live on Membership).
--    The column is dropped in a later release, never in the same release as its replacement.
-- Non-destructive. Rollback SQL: docs/runbooks/migrations.md.

DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(DISTINCT "role", ', ') INTO bad
    FROM "Membership"
   WHERE "role" NOT IN ('OWNER', 'ACCOUNTS', 'SALES', 'COLLECTOR', 'VIEWER');
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Membership.role has values outside the Role enum: %. Fix them before migrating.', bad;
  END IF;
END
$$;

CREATE TYPE "Role" AS ENUM ('OWNER', 'ACCOUNTS', 'SALES', 'COLLECTOR', 'VIEWER');

ALTER TABLE "Membership" ALTER COLUMN "role" TYPE "Role" USING ("role"::"Role");

ALTER TABLE "User" ALTER COLUMN "role" DROP NOT NULL;
