# Migration Runbook & Rollback Procedures

This document tracks all database schema migrations, safety notes, and documented rollback steps.

---

## 2026-10-18: `20261018093500_money_columns_to_decimal` (Task `P1-T2`)

- **Objective:** Convert monetary columns across 5 tables (`Invoice`, `PaymentEntry`, `Expense`, `VendorInvoice`, `VendorPayment`) from IEEE-754 `DoublePrecision` (`Float`) to PostgreSQL `DECIMAL(14,2)`.
- **Target Tables & Columns:**
  - `Expense`: `amount`, `gstAmount`
  - `Invoice`: `invoiceAmount`, `gstAmount`, `paidAmount`, `outstandingAmount`
  - `PaymentEntry`: `amount`
  - `VendorInvoice`: `invoiceAmount`, `gstAmount`, `paidAmount`, `outstandingAmount`
  - `VendorPayment`: `amount`
- **Safety Assessment:**
  - Destructive statements: None. Columns are altered in-place with type casting.
  - Locks: Short table locks during `ALTER COLUMN ... SET DATA TYPE`. Acceptable on development and maintenance windows.
  - Data Truncation: Floating-point precision beyond 2 decimal places (sub-paise fractions) rounds to 2 decimal places according to standard PostgreSQL numeric casting rules.

### Rollback SQL
If rollback is required, execute the following SQL to cast the columns back to `DOUBLE PRECISION`:

```sql
-- Rollback 20261018093500_money_columns_to_decimal

ALTER TABLE "Expense" ALTER COLUMN "amount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "gstAmount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "Invoice" ALTER COLUMN "outstandingAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "invoiceAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "paidAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "gstAmount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "PaymentEntry" ALTER COLUMN "amount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "VendorInvoice" ALTER COLUMN "invoiceAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "gstAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "paidAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "outstandingAmount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "VendorPayment" ALTER COLUMN "amount" SET DATA TYPE DOUBLE PRECISION;

-- Delete migration record from Prisma migrations table
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261018093500_money_columns_to_decimal';
```

---

## 2026-10-22: `20261022203000_tenancy_foundation` (Task `P1-T3`)

- **Objective:** Establish multi-tenancy foundation: create `Organization` and `Membership` models, add non-null `organizationId` foreign keys across 9 domain models, backfill existing records into `org_default_001`, add compound indexes, and enable PostgreSQL Row-Level Security (RLS) policies.
- **Target Tables & Columns:**
  - `Organization` (new table)
  - `Membership` (new table)
  - `Customer`: `organizationId`
  - `Invoice`: `organizationId`
  - `FollowUp`: `organizationId`
  - `PaymentEntry`: `organizationId`
  - `Vendor`: `organizationId`
  - `ExpenseCategory`: `organizationId`
  - `Expense`: `organizationId`
  - `VendorInvoice`: `organizationId`
  - `VendorPayment`: `organizationId`
- **Safety Assessment:**
  - Destructive statements: None. Data is retained and backfilled into `org_default_001`.
  - Backfill strategy: Follows 3-step pattern (add nullable -> backfill rows -> set NOT NULL).
  - Locks: Short table locks during index creation and `ALTER COLUMN SET NOT NULL`.
  - Data Truncation: None.

### Rollback SQL
If rollback is required, execute the following SQL:

```sql
-- Rollback 20261022203000_tenancy_foundation

-- Drop RLS policies
DROP POLICY IF EXISTS "tenant_isolation_vendor_invoice" ON "VendorInvoice";
DROP POLICY IF EXISTS "tenant_isolation_expense" ON "Expense";
DROP POLICY IF EXISTS "tenant_isolation_vendor" ON "Vendor";
DROP POLICY IF EXISTS "tenant_isolation_invoice" ON "Invoice";
DROP POLICY IF EXISTS "tenant_isolation_customer" ON "Customer";

ALTER TABLE "VendorPayment" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorInvoice" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Expense" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpenseCategory" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Vendor" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentEntry" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "FollowUp" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Invoice" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Customer" DISABLE ROW LEVEL SECURITY;

-- Drop foreign keys and columns
ALTER TABLE "VendorPayment" DROP CONSTRAINT IF EXISTS "VendorPayment_organizationId_fkey";
ALTER TABLE "VendorPayment" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "VendorInvoice" DROP CONSTRAINT IF EXISTS "VendorInvoice_organizationId_fkey";
ALTER TABLE "VendorInvoice" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "Expense" DROP CONSTRAINT IF EXISTS "Expense_organizationId_fkey";
ALTER TABLE "Expense" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "ExpenseCategory" DROP CONSTRAINT IF EXISTS "ExpenseCategory_organizationId_fkey";
ALTER TABLE "ExpenseCategory" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "Vendor" DROP CONSTRAINT IF EXISTS "Vendor_organizationId_fkey";
ALTER TABLE "Vendor" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "PaymentEntry" DROP CONSTRAINT IF EXISTS "PaymentEntry_organizationId_fkey";
ALTER TABLE "PaymentEntry" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "FollowUp" DROP CONSTRAINT IF EXISTS "FollowUp_organizationId_fkey";
ALTER TABLE "FollowUp" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "Invoice" DROP CONSTRAINT IF EXISTS "Invoice_organizationId_fkey";
ALTER TABLE "Invoice" DROP COLUMN IF EXISTS "organizationId";

ALTER TABLE "Customer" DROP CONSTRAINT IF EXISTS "Customer_organizationId_fkey";
ALTER TABLE "Customer" DROP COLUMN IF EXISTS "organizationId";

-- Drop tables
DROP TABLE IF EXISTS "Membership";
DROP TABLE IF EXISTS "Organization";

-- Delete migration record from Prisma migrations table
DELETE FROM "_prisma_migrations" WHERE "migration_name" IN ('20261022203000_tenancy_foundation', '20261022160259');
```

