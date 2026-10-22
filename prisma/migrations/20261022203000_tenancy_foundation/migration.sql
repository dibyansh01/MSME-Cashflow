-- Migration: 20261022203000_tenancy_foundation
-- Task: P1-T3 Tenancy Foundation

-- Ensure UUID generation functions are available across all PostgreSQL environments
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- Step 1: Create Organization and Membership tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gstin" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Membership" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Membership_organizationId_userId_key" UNIQUE ("organizationId", "userId")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Membership_organizationId_userId_key" ON "Membership"("organizationId", "userId");


-- ============================================================================
-- Step 2: Add NULLABLE organizationId column to all 9 domain tables
-- ============================================================================

ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "FollowUp" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "PaymentEntry" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Vendor" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "ExpenseCategory" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Expense" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "VendorInvoice" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "VendorPayment" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

-- ============================================================================
-- Step 3: Backfill Default Organization and existing data
-- ============================================================================

-- 3a. Insert default organization
INSERT INTO "Organization" ("id", "name", "timezone", "createdAt")
VALUES ('org_default_001', 'Default Organization', 'Asia/Kolkata', NOW())
ON CONFLICT ("id") DO NOTHING;

-- 3b. Backfill all existing users with Membership in Default Organization
INSERT INTO "Membership" ("id", "organizationId", "userId", "role", "createdAt")
SELECT gen_random_uuid()::text, 'org_default_001', "id", "role", NOW()
FROM "User"
ON CONFLICT ("organizationId", "userId") DO NOTHING;

-- 3c. Backfill existing domain rows
UPDATE "Customer" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "Invoice" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "FollowUp" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "PaymentEntry" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "Vendor" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "ExpenseCategory" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "Expense" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "VendorInvoice" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;
UPDATE "VendorPayment" SET "organizationId" = 'org_default_001' WHERE "organizationId" IS NULL;

-- ============================================================================
-- Step 4: Enforce NOT NULL constraints
-- ============================================================================

ALTER TABLE "Customer" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Invoice" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "FollowUp" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "PaymentEntry" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Vendor" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "ExpenseCategory" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Expense" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "VendorInvoice" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "VendorPayment" ALTER COLUMN "organizationId" SET NOT NULL;

-- ============================================================================
-- Step 5: Indexes and Constraints
-- ============================================================================

CREATE INDEX IF NOT EXISTS "Membership_organizationId_idx" ON "Membership"("organizationId");
CREATE INDEX IF NOT EXISTS "Membership_userId_idx" ON "Membership"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "Membership_organizationId_userId_key" ON "Membership"("organizationId", "userId");

CREATE INDEX IF NOT EXISTS "Customer_organizationId_idx" ON "Customer"("organizationId");
CREATE INDEX IF NOT EXISTS "Customer_organizationId_name_idx" ON "Customer"("organizationId", "name");

CREATE INDEX IF NOT EXISTS "Expense_organizationId_idx" ON "Expense"("organizationId");
CREATE INDEX IF NOT EXISTS "Expense_organizationId_expenseDate_idx" ON "Expense"("organizationId", "expenseDate");

CREATE INDEX IF NOT EXISTS "ExpenseCategory_organizationId_idx" ON "ExpenseCategory"("organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseCategory_organizationId_name_key" ON "ExpenseCategory"("organizationId", "name");

CREATE INDEX IF NOT EXISTS "FollowUp_organizationId_idx" ON "FollowUp"("organizationId");
CREATE INDEX IF NOT EXISTS "FollowUp_organizationId_invoiceId_idx" ON "FollowUp"("organizationId", "invoiceId");

CREATE INDEX IF NOT EXISTS "Invoice_organizationId_idx" ON "Invoice"("organizationId");
CREATE INDEX IF NOT EXISTS "Invoice_organizationId_customerId_idx" ON "Invoice"("organizationId", "customerId");
CREATE INDEX IF NOT EXISTS "Invoice_organizationId_dueDate_idx" ON "Invoice"("organizationId", "dueDate");
CREATE INDEX IF NOT EXISTS "Invoice_organizationId_status_idx" ON "Invoice"("organizationId", "status");

CREATE INDEX IF NOT EXISTS "PaymentEntry_organizationId_idx" ON "PaymentEntry"("organizationId");
CREATE INDEX IF NOT EXISTS "PaymentEntry_organizationId_invoiceId_idx" ON "PaymentEntry"("organizationId", "invoiceId");

CREATE INDEX IF NOT EXISTS "Vendor_organizationId_idx" ON "Vendor"("organizationId");
CREATE INDEX IF NOT EXISTS "Vendor_organizationId_name_idx" ON "Vendor"("organizationId", "name");

CREATE INDEX IF NOT EXISTS "VendorInvoice_organizationId_idx" ON "VendorInvoice"("organizationId");
CREATE INDEX IF NOT EXISTS "VendorInvoice_organizationId_vendorId_idx" ON "VendorInvoice"("organizationId", "vendorId");
CREATE INDEX IF NOT EXISTS "VendorInvoice_organizationId_dueDate_idx" ON "VendorInvoice"("organizationId", "dueDate");

CREATE INDEX IF NOT EXISTS "VendorPayment_organizationId_idx" ON "VendorPayment"("organizationId");
CREATE INDEX IF NOT EXISTS "VendorPayment_organizationId_vendorInvoiceId_idx" ON "VendorPayment"("organizationId", "vendorInvoiceId");

-- Foreign key constraints with CASCADE
ALTER TABLE "Membership" DROP CONSTRAINT IF EXISTS "Membership_organizationId_fkey";
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Membership" DROP CONSTRAINT IF EXISTS "Membership_userId_fkey";
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_organizationId_fkey";
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Invoice" DROP CONSTRAINT IF EXISTS "Invoice_organizationId_fkey";
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FollowUp" DROP CONSTRAINT IF EXISTS "FollowUp_organizationId_fkey";
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PaymentEntry" DROP CONSTRAINT IF EXISTS "PaymentEntry_organizationId_fkey";
ALTER TABLE "PaymentEntry" ADD CONSTRAINT "PaymentEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Vendor" DROP CONSTRAINT IF EXISTS "Vendor_organizationId_fkey";
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExpenseCategory" DROP CONSTRAINT IF EXISTS "ExpenseCategory_organizationId_fkey";
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Expense" DROP CONSTRAINT IF EXISTS "Expense_organizationId_fkey";
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VendorInvoice" DROP CONSTRAINT IF EXISTS "VendorInvoice_organizationId_fkey";
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VendorPayment" DROP CONSTRAINT IF EXISTS "VendorPayment_organizationId_fkey";
ALTER TABLE "VendorPayment" ADD CONSTRAINT "VendorPayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Step 6: PostgreSQL Row Level Security (RLS) Defence-in-Depth
-- ============================================================================

ALTER TABLE "Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FollowUp" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Vendor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpenseCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Expense" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorInvoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorPayment" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_customer" ON "Customer";
CREATE POLICY "tenant_isolation_customer" ON "Customer"
  AS PERMISSIVE FOR ALL
  USING (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  );

DROP POLICY IF EXISTS "tenant_isolation_invoice" ON "Invoice";
CREATE POLICY "tenant_isolation_invoice" ON "Invoice"
  AS PERMISSIVE FOR ALL
  USING (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  );

DROP POLICY IF EXISTS "tenant_isolation_vendor" ON "Vendor";
CREATE POLICY "tenant_isolation_vendor" ON "Vendor"
  AS PERMISSIVE FOR ALL
  USING (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  );

DROP POLICY IF EXISTS "tenant_isolation_expense" ON "Expense";
CREATE POLICY "tenant_isolation_expense" ON "Expense"
  AS PERMISSIVE FOR ALL
  USING (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  );

DROP POLICY IF EXISTS "tenant_isolation_vendor_invoice" ON "VendorInvoice";
CREATE POLICY "tenant_isolation_vendor_invoice" ON "VendorInvoice"
  AS PERMISSIVE FOR ALL
  USING (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_org', true), '') IS NULL
    OR "organizationId" = current_setting('app.current_org', true)
  );
