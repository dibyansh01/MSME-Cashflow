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


---

## Note: `20261022160259` (unnamed, applied 2026-10-22, before `tenancy_foundation`)

- **What it does:** recreates three foreign keys with `ON DELETE CASCADE`: `FollowUp.invoiceId`, `PaymentEntry.invoiceId`, `VendorPayment.vendorInvoiceId`. Deleting an invoice therefore deletes its follow-ups and payments.
- **Why it has no name:** it was generated by `prisma migrate dev` without `--name`. It is already applied everywhere; renaming the folder would break Prisma's migration history, so it stays as is.
- **Follow-up:** P1-T6 changes the two payment cascades to `RESTRICT` so money rows can't disappear without an audit row (DEVELOPMENT_PLAN P1-T6).

---

## 2026-12-10: `20261210120000_tenancy_hardening` (Task `P1-T4b`) [HUMAN GATE]

- **Objective:** make PostgreSQL Row-Level Security effective.
  1. Create the runtime role `cashflow_app` (`NOLOGIN`; not superuser, not owner, no `BYPASSRLS`) and grant it `SELECT/INSERT/UPDATE/DELETE` on all tables and sequences, plus default privileges for future tables. Revoke its access to `_prisma_migrations`.
  2. Replace the 5 permissive policies (which allowed **every** row when `app.current_org` was unset) with strict ones and add the 4 missing policies (`FollowUp`, `PaymentEntry`, `ExpenseCategory`, `VendorPayment`).
  3. On Supabase only: revoke `anon` and `authenticated` (Data API roles) from all `public` tables. With Supabase's default grants and the Data API enabled, `User` (password hashes) and `Membership`, which have no RLS, were readable through the REST API by anyone holding the project's anon key.
- **Safety assessment:**
  - Destructive statements: none. No table, column or row changes.
  - Locks: brief `ACCESS EXCLUSIVE` per table while each policy is replaced.
  - **Behaviour change:** a connection as `cashflow_app` with no tenant set sees zero rows. The app is unaffected because the tenant client sets the tenant on every query. Connections as the owner (migrations, seed, Supabase SQL editor) are not subject to RLS.
  - No password is stored in git. Each environment enables login by hand (below).
- **Verified on:** a fresh PostgreSQL 16 database migrated from zero by a **non-superuser** owner (as on Supabase): migrate → seed → app-role checks → rollback → re-apply.

### Production setup: app role on Supabase (one time, before deploying P1-T4b)
1. Back up: Supabase dashboard → Database → Backups (or `pg_dump` with the owner URL).
2. Apply migrations with the **owner** (direct connection, port 5432): `MIGRATION_DATABASE_URL="<supabase direct URL as postgres>" npx prisma migrate deploy`.
3. In the Supabase SQL editor (not a terminal, so the password stays out of shell history), enable login with a strong generated password:
   ```sql
   ALTER ROLE cashflow_app LOGIN PASSWORD '<generate: openssl rand -base64 32>';
   ```
4. Check the role can't bypass RLS (both must be `false`), and that the Data API roles have no table access (must return **zero rows**):
   ```sql
   SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'cashflow_app';
   SELECT grantee, table_name FROM information_schema.role_table_grants
    WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated');
   ```
   The migration's default-privilege changes cover tables created by the role that runs migrations (`postgres`). Tables created another way (e.g. by `supabase_admin` from the dashboard) need the same check. `service_role` keeps access by design; never ship its key to a browser.
5. In Vercel → Settings → Environment Variables:
   - `DATABASE_URL` = the Supabase **pooler** URL with user `cashflow_app.<project-ref>` and the new password. Copy the pooler URL format from Supabase → Connect, and replace the user and password. *Verify in the dashboard that the pooler accepts custom roles for your project.*
   - `MIGRATION_DATABASE_URL` = the owner (`postgres`) direct URL. Only needed where migrations run.
6. Redeploy, sign in, and check that the dashboard shows the same totals as before. If the logs show errors mentioning *prepared statement*, the transaction pooler (port 6543) is rejecting them: switch `DATABASE_URL` to the **session** pooler (port 5432, same `cashflow_app.<project-ref>` user) and redeploy.
7. If anything fails, set `DATABASE_URL` back to the owner URL and redeploy. RLS doesn't apply to the owner, so the app works exactly as before P1-T4b. Then investigate.

### Rollback SQL
Run as the owner, **after** pointing the app's `DATABASE_URL` back at the owner role. Tested 2026-12-10.

```sql
-- Rollback 20261210120000_tenancy_hardening
-- Run atomically: psql -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
-- FIRST point the app's DATABASE_URL back at the owner role and redeploy, or the app loses access.

-- 1. Drop the strict policies
DROP POLICY IF EXISTS "tenant_isolation_customer" ON "Customer";
DROP POLICY IF EXISTS "tenant_isolation_invoice" ON "Invoice";
DROP POLICY IF EXISTS "tenant_isolation_follow_up" ON "FollowUp";
DROP POLICY IF EXISTS "tenant_isolation_payment_entry" ON "PaymentEntry";
DROP POLICY IF EXISTS "tenant_isolation_vendor" ON "Vendor";
DROP POLICY IF EXISTS "tenant_isolation_expense_category" ON "ExpenseCategory";
DROP POLICY IF EXISTS "tenant_isolation_expense" ON "Expense";
DROP POLICY IF EXISTS "tenant_isolation_vendor_invoice" ON "VendorInvoice";
DROP POLICY IF EXISTS "tenant_isolation_vendor_payment" ON "VendorPayment";

-- 2. Restore the previous (permissive) policies on the original 5 tables
CREATE POLICY "tenant_isolation_customer" ON "Customer" AS PERMISSIVE FOR ALL
  USING (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true))
  WITH CHECK (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true));
CREATE POLICY "tenant_isolation_invoice" ON "Invoice" AS PERMISSIVE FOR ALL
  USING (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true))
  WITH CHECK (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true));
CREATE POLICY "tenant_isolation_vendor" ON "Vendor" AS PERMISSIVE FOR ALL
  USING (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true))
  WITH CHECK (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true));
CREATE POLICY "tenant_isolation_expense" ON "Expense" AS PERMISSIVE FOR ALL
  USING (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true))
  WITH CHECK (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true));
CREATE POLICY "tenant_isolation_vendor_invoice" ON "VendorInvoice" AS PERMISSIVE FOR ALL
  USING (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true))
  WITH CHECK (NULLIF(current_setting('app.current_org', true), '') IS NULL OR "organizationId" = current_setting('app.current_org', true));

-- 3. Remove the app role and its privileges
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM cashflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM cashflow_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM cashflow_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM cashflow_app;
REVOKE USAGE ON SCHEMA public FROM cashflow_app;
ALTER ROLE cashflow_app NOLOGIN;
-- Optional, once the role holds no privileges in ANY database of this cluster:
-- DROP ROLE cashflow_app;

-- 4. Supabase only, and only if you deliberately want the Data API back (NOT recommended):
-- GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;

-- 5. Forget the migration
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261210120000_tenancy_hardening';
```

---

## 2026-12-10: `20261210150000_membership_role_enum` (Task `P1-T5`)

- **Objective:** `Membership.role` becomes the PostgreSQL enum `Role` (`OWNER`, `ACCOUNTS`, `SALES`, `COLLECTOR`, `VIEWER`). `User.role` becomes nullable and is no longer read or written by the app.
- **Safety assessment:**
  - Destructive statements: none. `User.role` is kept, made nullable, and dropped in a **later** release (never in the same release as its replacement).
  - Pre-check: aborts with the offending values (e.g. `ADMIN`) if any membership has a role outside the enum. Nothing is changed in that case. Fix the rows, then re-run.
  - Locks: `ALTER COLUMN ... TYPE` rewrites `Membership` (a small table) under a brief exclusive lock.
  - Privileges: enum types are usable by `PUBLIC` by default, so `cashflow_app` needs no new grant.
- **Verified:** on a database with real text roles (converted correctly), with a bad role (aborted, no change), on seeded data, plus rollback → re-apply.
- **Deploy order:** run the migration, then deploy this app version straight away. Running the previous app version against the enum column was not tested.

### Rollback SQL
```sql
-- Rollback 20261210150000_membership_role_enum
-- Run atomically: psql -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
-- Deploy the previous app version first (it expects text roles and User.role).

-- 1. Membership.role back to text
ALTER TABLE "Membership" ALTER COLUMN "role" TYPE TEXT USING ("role"::text);
DROP TYPE "Role";

-- 2. Refill User.role from the user's oldest membership, then restore NOT NULL
UPDATE "User" u SET "role" = m."role"
  FROM (SELECT DISTINCT ON ("userId") "userId", "role" FROM "Membership" ORDER BY "userId", "createdAt") m
 WHERE u.id = m."userId" AND u."role" IS NULL;
UPDATE "User" SET "role" = 'VIEWER' WHERE "role" IS NULL; -- users with no membership
ALTER TABLE "User" ALTER COLUMN "role" SET NOT NULL;

-- 3. Forget the migration
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261210150000_membership_role_enum';
```

## 2026-12-11: `20261211080000_audit_log` (Task `P1-T6`) [HUMAN GATE]

- **Objective:** new `AuditLog` table (append-only, tenant RLS) and enum `AuditAction`; `PaymentEntry → Invoice` and `VendorPayment → VendorInvoice` change from `ON DELETE CASCADE` to `ON DELETE RESTRICT`.
- **Safety assessment:**
  - Destructive statements: none. No existing row changes. The two foreign keys are dropped and re-added in the same migration (brief lock on `PaymentEntry` and `VendorPayment`, both small; the re-add validates existing rows, which already satisfy it).
  - Privileges: `cashflow_app` gets `SELECT, INSERT` on `AuditLog`; `UPDATE, DELETE, TRUNCATE` are revoked (the P1-T4b default privileges would otherwise grant them). The grant block is skipped if the role doesn't exist yet.
  - Behaviour change: deleting an invoice or vendor bill that has payments now fails. The app has no delete UI for these today.
- **Verified:** applied on a seeded database; app role confirmed `INSERT,SELECT` only; integration tests prove the app role can't `UPDATE`/`DELETE`/`TRUNCATE` audit rows and can't see another organization's rows; rollback → re-apply tested.
- **Deploy order:** run the migration, then deploy this app version (it writes audit rows; the previous version simply doesn't).
- **Production check after deploy (Supabase SQL editor):**
  ```sql
  SELECT privilege_type FROM information_schema.role_table_grants
   WHERE table_name = 'AuditLog' AND grantee = 'cashflow_app' ORDER BY 1;  -- expect INSERT, SELECT
  ```

### Rollback SQL
```sql
-- Rollback 20261211080000_audit_log
-- Run atomically: psql -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
-- Deploy the previous app version first (it does not write audit rows).
-- WARNING: this deletes the audit history. Export it first if you need it:
--   \copy (SELECT * FROM "AuditLog") TO 'auditlog-backup.csv' CSV HEADER

-- 1. Audit table, its policy and enum
DROP TABLE "AuditLog";
DROP TYPE "AuditAction";

-- 2. Payments go back to ON DELETE CASCADE
ALTER TABLE "PaymentEntry" DROP CONSTRAINT "PaymentEntry_invoiceId_fkey";
ALTER TABLE "PaymentEntry" ADD CONSTRAINT "PaymentEntry_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VendorPayment" DROP CONSTRAINT "VendorPayment_vendorInvoiceId_fkey";
ALTER TABLE "VendorPayment" ADD CONSTRAINT "VendorPayment_vendorInvoiceId_fkey"
  FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Forget the migration
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211080000_audit_log';
```

## 2026-12-11: `20261211140000_login_rate_limit` (Task `P1-T7a`) [HUMAN GATE]

- **Objective:** new table `LoginFailure` (failed sign-ins, keyed hashes only) for login rate limiting.
- **Safety assessment:** creates one table and three indexes; no existing data touched. Not tenant data, so no RLS (it is read before anyone is signed in). App role: `SELECT, INSERT, DELETE` only; Supabase `anon`/`authenticated`: nothing.
- **Verified:** applied on a seeded database; grants checked; integration tests as the app role (lockout, window, hashes only, no UPDATE); rollback → re-apply tested.
- **Deploy order:** migration first, then this app version (it fails sign-in with an error if the table is missing).
- **Production check after deploy (Supabase SQL editor):**
  ```sql
  SELECT privilege_type FROM information_schema.role_table_grants
   WHERE table_name = 'LoginFailure' AND grantee = 'cashflow_app' ORDER BY 1;  -- expect DELETE, INSERT, SELECT
  ```

### Rollback SQL
```sql
-- Rollback 20261211140000_login_rate_limit
-- Run atomically: psql -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
-- Deploy the previous app version first (this version reads and writes "LoginFailure").
DROP TABLE "LoginFailure";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211140000_login_rate_limit';
```

## 2026-12-11: `20261211150000_payment_status_enum` (Task `P2-T3` part 2) [HUMAN GATE]

- **Objective:** `Invoice.status` and `VendorInvoice.status` become the enum `PaymentStatus` (`UNPAID`, `PARTIAL`, `PAID`). `OVERDUE` can no longer be stored (ADR 0003).
- **Hand-written on purpose:** Prisma's generated SQL drops and re-adds the column (data loss). This migration converts in place with `ALTER COLUMN … TYPE … USING`, which keeps the data and the two status indexes.
- **Steps (one transaction):**
  1. Pre-check: if any row has a value other than `UNPAID`/`PARTIAL`/`PAID`/`OVERDUE`, it stops with `payment_status_enum: unknown status values: …` and changes nothing.
  2. Rows stored as `OVERDUE` get their payment state from the amounts: nothing outstanding → `PAID`; something paid → `PARTIAL`; else `UNPAID`.
  3. Create the enum; drop any column default; cast both columns.
- **Verified locally:** abort on an unknown value (data untouched, migration marked failed); `OVERDUE` rows converted (`0 paid` → `UNPAID`, `100 paid` → `PARTIAL`); indexes kept; `prisma migrate diff` shows no drift; rollback → re-apply; unit + integration tests; app smoke test (lists, filters, exports, dashboard, cash flow).
- **Before deploying (Supabase SQL editor)** — expect no rows:
  ```sql
  SELECT 'Invoice' t, status, count(*) FROM "Invoice" WHERE status NOT IN ('UNPAID','PARTIAL','PAID','OVERDUE') GROUP BY status
  UNION ALL
  SELECT 'VendorInvoice', status, count(*) FROM "VendorInvoice" WHERE status NOT IN ('UNPAID','PARTIAL','PAID','OVERDUE') GROUP BY status;
  ```
  If the pre-check fails during deploy: fix the listed rows, then `npx prisma migrate resolve --rolled-back 20261211150000_payment_status_enum` and deploy again.
- **Deploy order:** migration first, then this app version. The previous app version keeps working against the enum (tested: its 77 integration tests, including invoice creation and payments, pass on a migrated database).
- **Locking:** the column type change rewrites `Invoice` and `VendorInvoice` and their indexes under an exclusive lock (reads and writes wait). Seconds at pilot size; run off-peak and check row counts first (`SELECT count(*) FROM "Invoice"; SELECT count(*) FROM "VendorInvoice";`). If it hits a `statement_timeout` it rolls back cleanly.
- **Optional data check** (not changed by this migration): rows whose stored state disagrees with the amounts
  ```sql
  SELECT id, status, "paidAmount", "outstandingAmount" FROM "Invoice"
   WHERE (status = 'PAID' AND "outstandingAmount" > 0) OR (status <> 'PAID' AND "outstandingAmount" <= 0);
  ```

### Rollback SQL
```sql
-- Rollback 20261211150000_payment_status_enum
-- Run atomically: psql -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
-- Rows converted from OVERDUE are not turned back (OVERDUE is computed by the app).
ALTER TABLE "Invoice" ALTER COLUMN "status" TYPE TEXT USING "status"::text;
ALTER TABLE "VendorInvoice" ALTER COLUMN "status" TYPE TEXT USING "status"::text;
DROP TYPE "PaymentStatus";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211150000_payment_status_enum';
```

## 2026-12-11: `20261211170000_receipt_ledger` (Task `P2-T2a`) [HUMAN GATE]

- **Objective:** receivables ledger (ADR 0012): new tables `Receipt`, `ReceiptAllocation`, `Adjustment`, `CreditNote` (+ enum `AdjustmentType`); existing payments moved into it; `PaymentEntry` becomes read-only history.
- **Steps (one transaction):**
  1. Pre-checks (stop with a `receipt_ledger: …` message listing ids; nothing changed): payments adding up to more than an invoice's `paidAmount`; a payment ≤ 0; `paidAmount` above the invoice total.
  2. Create tables, positive-amount CHECKs, RLS policies, indexes, `RESTRICT` foreign keys.
  3. Each `PaymentEntry` → `Receipt` (same id) + one allocation. `paidAmount − Σ payments > 0` → opening receipt (`isOpening`, dated the invoice date).
  4. Verify: every invoice's allocations = its `paidAmount`, else stop.
  5. Grants: app role read/write on the ledger; `INSERT, UPDATE` on `PaymentEntry` revoked; Supabase `anon`/`authenticated` get nothing.
- **Does not change** any invoice amount, paid amount, outstanding or status.
- **Verified locally (seeded DB, 103 invoices, 34 payments):** abort on bad data (no tables created); receipts total = invoices' paid total to the paisa (₹7,83,878.18); 2 opening receipts dated the invoice date; same ids kept; 0 mismatches; RLS on; grants as above; no drift; rollback (with a receipt recorded after deploy, copied back) → re-apply; unit (402) + integration (98) tests; each pre-check tested; app smoke test.
- **Before deploying (Supabase SQL editor)** — expect no rows:
  ```sql
  SELECT i.id, i."paidAmount", sum(p.amount) AS payments
    FROM "Invoice" i JOIN "PaymentEntry" p ON p."invoiceId" = i.id
   GROUP BY i.id, i."paidAmount" HAVING sum(p.amount) > i."paidAmount";
  ```
- **Also before deploying — stale cached balances** (not fatal; the next receipt on such an invoice recomputes it from the ledger, so review them first):
  ```sql
  SELECT id, "invoiceAmount", "gstAmount", "paidAmount", "outstandingAmount", status FROM "Invoice"
   WHERE "outstandingAmount" <> "invoiceAmount" + COALESCE("gstAmount", 0) - "paidAmount";
  ```
- **If it fails:** the whole migration rolls back. Fix the listed rows, `npx prisma migrate resolve --rolled-back 20261211170000_receipt_ledger`, deploy again.
- **Deploy order:** migration and this app version together (the previous version writes `PaymentEntry`, which the migration makes read-only: recording a payment on the old version fails until the new one is live). Run off-peak.
- **After deploy, any time** — cache matches ledger (expect 0):
  ```sql
  SELECT count(*) FROM "Invoice" i
   WHERE i."paidAmount" <> COALESCE((SELECT sum(amount) FROM "ReceiptAllocation" a WHERE a."invoiceId" = i.id), 0);
  ```

### Rollback SQL
```sql
-- Rollback 20261211170000_receipt_ledger
-- Run atomically: psql -v ON_ERROR_STOP=1 --single-transaction -f rollback.sql
-- Deploy the previous app version first (this version writes receipts, not PaymentEntry).
-- 1. Stop if adjustments or credit notes exist: the old app cannot represent them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Adjustment") OR EXISTS (SELECT 1 FROM "CreditNote") THEN
    RAISE EXCEPTION 'rollback: adjustments or credit notes exist; the previous version cannot show them';
  END IF;
END $$;
-- 2. Copy receipts recorded after the migration back to PaymentEntry (opening amounts stay in paidAmount only).
INSERT INTO "PaymentEntry" ("id", "organizationId", "invoiceId", "amount", "paymentDate", "method", "reference", "notes", "createdAt")
SELECT a.id, a."organizationId", a."invoiceId", a.amount, r."receivedOn", r.method, r.reference, r.notes, r."createdAt"
FROM "ReceiptAllocation" a JOIN "Receipt" r ON r.id = a."receiptId"
WHERE NOT r."isOpening" AND NOT EXISTS (SELECT 1 FROM "PaymentEntry" p WHERE p.id IN (r.id, a.id));
-- Lost on rollback: unallocated (on-account) parts of receipts (none until P2-T2b); opening receipts
-- live on only as Invoice.paidAmount, as before the migration.
-- 3. Drop the ledger and give the app back write access to PaymentEntry.
DROP TABLE "ReceiptAllocation";
DROP TABLE "Adjustment";
DROP TABLE "CreditNote";
DROP TABLE "Receipt";
DROP TYPE "AdjustmentType";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    GRANT INSERT, UPDATE ON TABLE "PaymentEntry" TO cashflow_app;
  END IF;
END $$;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211170000_receipt_ledger';
```

## 2026-12-11: `20261211190000_password_change_flags` (Task `P1-T7c`) [HUMAN GATE]

- **Objective:** two columns on `User`: `mustChangePassword` (temporary password set by an Owner) and `passwordChangedAt` (ends sessions signed in before a password change).
- **Safety assessment:** adds columns only. Existing users get `false` / `NULL`, so nobody is locked out or signed out by the migration. The app role's existing table grants on `User` cover the new columns.
- **Verified:** applied on a seeded database; rollback → re-apply tested; no schema drift; integration tests as the app role.
- **Deploy order:** migration first, then this app version (sign-in reads the new columns). The previous app version works with the columns present.

### Rollback SQL
```sql
-- Rollback 20261211190000_password_change_flags
-- Deploy the previous app version first (this version reads the columns at sign-in).
ALTER TABLE "User" DROP COLUMN "mustChangePassword", DROP COLUMN "passwordChangedAt";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211190000_password_change_flags';
```

## 2026-12-11: `20261211210000_party_fields` (Task `P2-T4a`) [HUMAN GATE]

- **Objective:** party details: Customer `gstin`, `creditLimit`, `segment`; Vendor `gstin`, `udyamNumber`, `msmeCategory` (new enum), `hasWrittenAgreement`, `agreedCreditDays`. CHECK constraints: credit limit ≥ 0, agreed days 0–365.
- **Safety assessment:** adds columns and one enum; existing rows get NULL / `UNKNOWN`. No data moved. Existing table grants cover the new columns.
- **Verified:** applied on a seeded database; rollback → re-apply tested; no drift; integration tests as the app role.
- **Deploy order:** migration first, then this app version. The previous app version works with the columns present.

### Rollback SQL
```sql
-- Rollback 20261211210000_party_fields (deploy the previous app version first)
ALTER TABLE "Customer" DROP COLUMN "creditLimit", DROP COLUMN "gstin", DROP COLUMN "segment";
ALTER TABLE "Vendor" DROP COLUMN "agreedCreditDays", DROP COLUMN "gstin", DROP COLUMN "hasWrittenAgreement",
  DROP COLUMN "msmeCategory", DROP COLUMN "udyamNumber";
DROP TYPE "MsmeCategory";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211210000_party_fields';
```

## 2026-12-11: `20261211230000_payment_promises` (Task `P2-T5a`) [HUMAN GATE]

- **Objective:** new table `PaymentPromise` (customer promises to pay), with CHECKs (amount > 0, promised date ≥ date made), RLS policy `tenant_isolation_payment_promise`, app-role grants; Supabase `anon`/`authenticated` get nothing.
- **Safety assessment:** new table only; no existing data touched.
- **Verified:** applied on a seeded database; RLS on and grants checked; rollback → re-apply tested; no drift; RLS integration tests cover the new table.
- **Deploy order:** migration first, then this app version.
- **Production check after deploy (Supabase SQL editor):**
  ```sql
  SELECT relrowsecurity FROM pg_class WHERE relname = 'PaymentPromise';  -- expect true
  SELECT privilege_type FROM information_schema.role_table_grants
   WHERE table_name = 'PaymentPromise' AND grantee = 'cashflow_app' ORDER BY 1;  -- DELETE, INSERT, SELECT, UPDATE
  ```

### Rollback SQL
```sql
-- Rollback 20261211230000_payment_promises (deploy the previous app version first)
DROP TABLE "PaymentPromise";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211230000_payment_promises';
```

## 2026-12-12: `20261212090000_import_framework` (Task `P3-T1a`) [HUMAN GATE]

- **Objective:** the import framework (ADR 0005).
  - New tables `ImportBatch` and `ImportRow`, with enums `ImportKind`, `ImportStatus` and `ImportRowStatus`.
  - `importBatchId` (nullable, SET NULL) on `Customer`, `Vendor`, `Invoice` and `VendorInvoice`.
  - `externalRef` (nullable) on `Invoice` and `VendorInvoice`, unique per organization.
  - CHECKs on counts and row numbers; RLS on both tables; app-role grants; Supabase `anon`/`authenticated` get nothing.
- **Safety assessment:** additive only. The new columns are empty, so the unique indexes can't fail on existing data. Brief locks while columns and indexes are added.
- **Verified:**
  - Applied on seeded databases. RLS is on, and the grants are SELECT, INSERT, UPDATE, DELETE.
  - Rollback, then re-apply, tested with no drift.
  - The integration tests cover preview, commit, re-upload, rollback, a race between two commits, and another company. RLS tests include both tables.
- **Deploy order:** migration first, then this app version. The previous version works with the columns present.
- **Production check after deploy:**
  ```sql
  SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('ImportBatch', 'ImportRow');  -- both true
  ```

### Rollback SQL
```sql
-- Rollback 20261212090000_import_framework (deploy the previous app version first)
-- Imported bills and parties stay; they only lose their link to the batch.
ALTER TABLE "Invoice" DROP COLUMN "importBatchId", DROP COLUMN "externalRef";
ALTER TABLE "VendorInvoice" DROP COLUMN "importBatchId", DROP COLUMN "externalRef";
ALTER TABLE "Customer" DROP COLUMN "importBatchId";
ALTER TABLE "Vendor" DROP COLUMN "importBatchId";
DROP TABLE "ImportRow";
DROP TABLE "ImportBatch";
DROP TYPE "ImportRowStatus";
DROP TYPE "ImportStatus";
DROP TYPE "ImportKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261212090000_import_framework';
```

## 2026-12-12: `20261212150000_import_mappings` (Task `P3-T1b`) [HUMAN GATE]

- **Objective:** remember the columns a person chose for a file layout. New table `ImportMapping` (organization, kind, header signature, chosen column numbers as JSON object), unique per organization + kind + signature. CHECKs on signature length and JSON shape; RLS; app-role grants; nothing for `anon`/`authenticated`.
- **Safety assessment:** additive only, one new empty table. Stores no file contents.
- **Verified:** applied on dev, test and the rehearsal copy; no drift; rollback SQL tested in a transaction; RLS tests include the table; integration tests cover choose, remember, reuse and another company.
- **Deploy order:** migration first, then this app version. The previous version ignores the table.
- **Production check after deploy:**
  ```sql
  SELECT relrowsecurity FROM pg_class WHERE relname = 'ImportMapping';  -- true
  ```

### Rollback SQL
```sql
-- Rollback 20261212150000_import_mappings (deploy the previous app version first). Saved column choices are lost.
DROP TABLE "ImportMapping";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261212150000_import_mappings';
```

## 2026-12-28: `20261228090000_cash_position` (Task `P4-T1`) [HUMAN GATE]

- **Objective:** inputs of the 13-week forecast. New tables `BankBalanceSnapshot` and `Commitment`, enums `CommitmentKind` and `CommitmentFrequency`. CHECKs (commitment amount > 0, ends on/after first due date, label lengths). RLS. Grants: balances SELECT/INSERT/DELETE (no UPDATE), commitments SELECT/INSERT/UPDATE (no DELETE); the default privileges from `tenancy_hardening` are explicitly revoked where not needed. Nothing for `anon`/`authenticated`.
- **Safety assessment:** additive only: two new empty tables.
- **Verified:** applied on fresh dev and test databases; no drift; rollback SQL tested in a transaction; privileges checked (`information_schema.role_table_grants`); integration tests cover roles, audit, another company, and that the app role can't update a balance or delete a commitment.
- **Deploy order:** migration first, then this app version.
- **Production check after deploy:**
  ```sql
  SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('BankBalanceSnapshot', 'Commitment');  -- both true
  SELECT table_name, string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
   WHERE grantee = 'cashflow_app' AND table_name IN ('BankBalanceSnapshot', 'Commitment') GROUP BY 1;
  -- BankBalanceSnapshot DELETE,INSERT,SELECT · Commitment INSERT,SELECT,UPDATE
  ```

### Rollback SQL
```sql
-- Rollback 20261228090000_cash_position (deploy the previous app version first). Entered balances and commitments are lost.
DROP TABLE "Commitment";
DROP TABLE "BankBalanceSnapshot";
DROP TYPE "CommitmentFrequency";
DROP TYPE "CommitmentKind";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261228090000_cash_position';
```

## Production upgrade: rehearsal and procedure (2026-12-12)

**State of Supabase on 2026-12-12** (read-only `prisma migrate status`):
- Applied up to `20261022203000_tenancy_foundation`.
- **10 pending** at the time of the check, `tenancy_hardening` → `import_framework`; **12** now, with `import_mappings` and `cash_position` (both additive).
- The live app (`main`) is 86+ commits behind `dev`.

**Rehearsal, all passed.** It ran on a local copy built to the same migration state, with Supabase-like `anon` and `authenticated` roles. The copy held 2 companies, 200 invoices (29 stored as OVERDUE), 200 payments, 80 invoices with paid amounts but no payment rows, vendors and expenses.
- Every pre-check above returned no rows.
- `prisma migrate deploy` applied all pending migrations in about 6 s.
- Invoice, vendor-bill, customer, expense and payment totals matched before and after, to the paisa.
- Receipts: 200 copied payments (₹12,13,548.12) plus 80 opening receipts (₹9,45,687.50) equal the invoices' paid total (₹21,59,235.62). Cache vs ledger mismatches: 0.
- OVERDUE was converted to UNPAID or PARTIAL from the amounts.
- `anon`/`authenticated` were left with 0 grants. `cashflow_app` is not superuser and has no BYPASSRLS.
- No schema drift.
- The full integration suite (139 tests) passed against the migrated copy.
- The built app was signed in as each company: every page returned 200, each company saw only its own customers, and the other company's records were "not found".

**Procedure (owner does this, in one sitting, off-peak):**
1. **Backup:** Supabase → Database → Backups. Take or confirm a fresh backup, or run `pg_dump` with the owner connection.
2. **Pre-checks:** in the Supabase SQL editor, run each pre-check query in this file (membership roles, payment status values, receipt_ledger over-payments, stale balances). All should return no rows.
3. **Migrate:** from a machine whose `.env` has `MIGRATION_DATABASE_URL` set to the owner's direct connection, run `npx prisma migrate deploy`.
4. **Set up the app role:** follow "Production setup: app role on Supabase" (P1-T4b section). Give `cashflow_app` a login password, then set `DATABASE_URL` (app role, pooler) and `MIGRATION_DATABASE_URL` in Vercel.
5. **Deploy straight away:** merge `dev` → `main`, so Vercel deploys. The old app must not keep running against the migrated database, because `receipt_ledger` makes `PaymentEntry` read-only for the app role.
6. **After deploy:** run each "after deploy" check in this file, sign in, and compare the dashboard totals with the step-1 backup.
