-- Migration: 20261211140000_login_rate_limit
-- Task: P1-T7a Auth hardening (login rate limit) [HUMAN GATE]
--
-- New table "LoginFailure": one row per failed sign-in, holding keyed hashes of the email
-- and IP (never the raw values). Not tenant data (no organizationId, no RLS): it is read
-- and written before anyone is signed in.
-- Non-destructive: creates one table. Rollback SQL: docs/runbooks/migrations.md.

-- CreateTable
CREATE TABLE "LoginFailure" (
    "id" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginFailure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoginFailure_emailHash_createdAt_idx" ON "LoginFailure"("emailHash", "createdAt");

-- CreateIndex
CREATE INDEX "LoginFailure_ipHash_createdAt_idx" ON "LoginFailure"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "LoginFailure_createdAt_idx" ON "LoginFailure"("createdAt");


-- ============================================================================
-- Privileges: the app role may read, add and delete (cleanup) failures; never update.
-- Supabase Data API roles get nothing (repeats the P1-T4b default, explicitly).
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    REVOKE ALL ON TABLE "LoginFailure" FROM cashflow_app;
    GRANT SELECT, INSERT, DELETE ON TABLE "LoginFailure" TO cashflow_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "LoginFailure" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "LoginFailure" FROM authenticated;
  END IF;
END
$$;
