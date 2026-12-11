-- Migration: 20261211150000_payment_status_enum
-- Task: P2-T3 part 2 Computed status (ADR 0003) [HUMAN GATE]
--
-- "Invoice".status and "VendorInvoice".status become the enum "PaymentStatus"
-- (UNPAID, PARTIAL, PAID). OVERDUE is no longer a valid stored value: overdue is computed
-- from the due date (ADR 0003). The app never wrote OVERDUE; older demo seeds did.
--
-- 1. Abort (nothing changed) if any row has a status other than UNPAID/PARTIAL/PAID/OVERDUE.
-- 2. Rows with OVERDUE get their payment state from their amounts:
--      outstanding <= 0 → PAID; paid > 0 → PARTIAL; else UNPAID.
-- 3. Convert both columns in place (no drop/re-add, no data loss).
-- Rollback SQL: docs/runbooks/migrations.md (OVERDUE values are not restored; not needed).

-- 1. Pre-check
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(DISTINCT v, ', ') INTO bad FROM (
    SELECT status AS v FROM "Invoice" WHERE status NOT IN ('UNPAID', 'PARTIAL', 'PAID', 'OVERDUE')
    UNION ALL
    SELECT status FROM "VendorInvoice" WHERE status NOT IN ('UNPAID', 'PARTIAL', 'PAID', 'OVERDUE')
  ) x;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'payment_status_enum: unknown status values: %. Fix these rows, then re-run.', bad;
  END IF;
END
$$;

-- 2. OVERDUE → payment state from amounts
UPDATE "Invoice" SET status = CASE
    WHEN "outstandingAmount" <= 0 THEN 'PAID'
    WHEN "paidAmount" > 0 THEN 'PARTIAL'
    ELSE 'UNPAID' END
  WHERE status = 'OVERDUE';
UPDATE "VendorInvoice" SET status = CASE
    WHEN "outstandingAmount" <= 0 THEN 'PAID'
    WHEN "paidAmount" > 0 THEN 'PARTIAL'
    ELSE 'UNPAID' END
  WHERE status = 'OVERDUE';

-- 3. Enum type and in-place conversion
CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID');
-- The columns have no default (schema has none); drop any stray one so the cast cannot fail.
ALTER TABLE "Invoice" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "VendorInvoice" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Invoice" ALTER COLUMN "status" TYPE "PaymentStatus" USING ("status"::"PaymentStatus");
ALTER TABLE "VendorInvoice" ALTER COLUMN "status" TYPE "PaymentStatus" USING ("status"::"PaymentStatus");
