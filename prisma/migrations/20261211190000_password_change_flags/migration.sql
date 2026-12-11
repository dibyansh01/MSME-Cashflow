-- P1-T7c: force a first-time password change and end older sessions after a change.
-- Adds two columns only; existing users keep mustChangePassword = false and no
-- passwordChangedAt, so nobody is signed out or locked out by this migration.
-- Rollback (docs/runbooks/migrations.md):
--   ALTER TABLE "User" DROP COLUMN "mustChangePassword", DROP COLUMN "passwordChangedAt";

ALTER TABLE "User" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3);
