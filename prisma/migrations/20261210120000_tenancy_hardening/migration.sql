-- Migration: 20261210120000_tenancy_hardening
-- Task: P1-T4b Tenancy hardening [HUMAN GATE]
--
-- 1. Creates the runtime role `cashflow_app` (NOLOGIN, not superuser, not owner, no BYPASSRLS).
--    No password lives here: each environment enables login by hand (docs/runbooks/migrations.md).
-- 2. Replaces the permissive tenant policies (which allowed every row when app.current_org was
--    unset) with strict ones, and adds the 4 policies that were missing.
-- 3. On Supabase, removes Data API roles' (anon, authenticated) access to the public schema.
--
-- Non-destructive: no table, column or row is changed. Rollback SQL: docs/runbooks/migrations.md.

-- ============================================================================
-- Step 1: Runtime role for the application
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    -- Defaults: NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS.
    CREATE ROLE cashflow_app NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO cashflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cashflow_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cashflow_app;

-- Tables and sequences created by later migrations (run as this same owner role).
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cashflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO cashflow_app;

-- The app never reads or writes migration history.
REVOKE ALL ON TABLE "_prisma_migrations" FROM cashflow_app;

-- ============================================================================
-- Step 2: Strict tenant isolation policies on all 9 tenant tables
-- An unset app.current_org yields NULL or '' -> the comparison is never true -> zero rows.
-- ============================================================================

ALTER TABLE "Customer" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_customer" ON "Customer";
CREATE POLICY "tenant_isolation_customer" ON "Customer"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "Invoice" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_invoice" ON "Invoice";
CREATE POLICY "tenant_isolation_invoice" ON "Invoice"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "FollowUp" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_follow_up" ON "FollowUp";
CREATE POLICY "tenant_isolation_follow_up" ON "FollowUp"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "PaymentEntry" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_payment_entry" ON "PaymentEntry";
CREATE POLICY "tenant_isolation_payment_entry" ON "PaymentEntry"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "Vendor" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_vendor" ON "Vendor";
CREATE POLICY "tenant_isolation_vendor" ON "Vendor"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "ExpenseCategory" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_expense_category" ON "ExpenseCategory";
CREATE POLICY "tenant_isolation_expense_category" ON "ExpenseCategory"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "Expense" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_expense" ON "Expense";
CREATE POLICY "tenant_isolation_expense" ON "Expense"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "VendorInvoice" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_vendor_invoice" ON "VendorInvoice";
CREATE POLICY "tenant_isolation_vendor_invoice" ON "VendorInvoice"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

ALTER TABLE "VendorPayment" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation_vendor_payment" ON "VendorPayment";
CREATE POLICY "tenant_isolation_vendor_payment" ON "VendorPayment"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- ============================================================================
-- Step 3: Supabase Data API roles get no access to application tables
-- (No-op on plain PostgreSQL, where these roles do not exist.)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated;
  END IF;
END
$$;
