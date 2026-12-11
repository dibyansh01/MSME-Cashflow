-- Migration: 20261211170000_receipt_ledger
-- Task: P2-T2a Receivables ledger (ADR 0012) [HUMAN GATE]
--
-- 1. New tables Receipt, ReceiptAllocation, Adjustment, CreditNote (+ enum AdjustmentType),
--    amounts must be > 0, row-level security like every tenant table.
-- 2. Every PaymentEntry becomes one Receipt (same id) with one allocation to its invoice.
--    The part of Invoice.paidAmount not covered by payments (amount marked paid when the
--    invoice was entered) becomes an opening receipt (isOpening = true), dated the invoice date.
-- 3. Aborts (nothing changed) if any invoice's payments add up to more than its paidAmount,
--    any payment is <= 0, or any paidAmount exceeds the invoice total.
-- 4. Verifies Σ allocations = paidAmount for every invoice.
-- 5. PaymentEntry becomes read-only history for the app role (deprecated; dropped after one release).
-- Invoice.paidAmount / outstandingAmount / status are NOT changed by this migration.

-- Abort first, before creating anything.
DO $$
DECLARE bad TEXT;
BEGIN
  SELECT string_agg(i.id, ', ') INTO bad FROM (
    SELECT i.id FROM "Invoice" i JOIN "PaymentEntry" p ON p."invoiceId" = i.id
    GROUP BY i.id, i."paidAmount" HAVING sum(p.amount) > i."paidAmount" LIMIT 20
  ) i;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'receipt_ledger: payments exceed paidAmount on invoices: %. Fix these rows, then re-run.', bad;
  END IF;
  SELECT string_agg(id, ', ') INTO bad FROM (
    SELECT id FROM "PaymentEntry" WHERE amount <= 0 LIMIT 20
  ) p;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'receipt_ledger: payments with zero or negative amount: %. Fix these rows, then re-run.', bad;
  END IF;
  -- paidAmount above the total would make every later receipt refused (ledger over-settled).
  SELECT string_agg(id, ', ') INTO bad FROM (
    SELECT id FROM "Invoice" WHERE "paidAmount" > "invoiceAmount" + COALESCE("gstAmount", 0) LIMIT 20
  ) i;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'receipt_ledger: paidAmount exceeds invoice total on invoices: %. Fix these rows, then re-run.', bad;
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "AdjustmentType" AS ENUM ('TDS', 'DISCOUNT', 'SHORT_PAY', 'WRITE_OFF');

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "receivedOn" TIMESTAMP(3) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "isOpening" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptAllocation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceiptAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Adjustment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "type" "AdjustmentType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "adjustedOn" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "creditNoteNo" TEXT NOT NULL,
    "issuedOn" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Receipt_organizationId_receivedOn_idx" ON "Receipt"("organizationId", "receivedOn");

-- CreateIndex
CREATE INDEX "Receipt_organizationId_customerId_idx" ON "Receipt"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "ReceiptAllocation_organizationId_invoiceId_idx" ON "ReceiptAllocation"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "ReceiptAllocation_receiptId_idx" ON "ReceiptAllocation"("receiptId");

-- CreateIndex
CREATE INDEX "Adjustment_organizationId_invoiceId_idx" ON "Adjustment"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "CreditNote_organizationId_invoiceId_idx" ON "CreditNote"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_organizationId_creditNoteNo_key" ON "CreditNote"("organizationId", "creditNoteNo");

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Amounts are always positive.
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "ReceiptAllocation" ADD CONSTRAINT "ReceiptAllocation_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_amount_positive" CHECK ("amount" > 0);

-- Row-level security (same policy as every tenant table, ADR 0001).
ALTER TABLE "Receipt" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_receipt" ON "Receipt" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));
ALTER TABLE "ReceiptAllocation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_receipt_allocation" ON "ReceiptAllocation" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));
ALTER TABLE "Adjustment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_adjustment" ON "Adjustment" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));
ALTER TABLE "CreditNote" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_credit_note" ON "CreditNote" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- 2a. One receipt per payment (same id, so history stays traceable) and its allocation.
INSERT INTO "Receipt" ("id", "organizationId", "customerId", "amount", "receivedOn", "method", "reference", "notes", "isOpening", "createdAt")
SELECT p.id, p."organizationId", i."customerId", p.amount, p."paymentDate", p.method, p.reference, p.notes, false, p."createdAt"
FROM "PaymentEntry" p JOIN "Invoice" i ON i.id = p."invoiceId";

INSERT INTO "ReceiptAllocation" ("id", "organizationId", "receiptId", "invoiceId", "amount", "createdAt")
SELECT gen_random_uuid()::text, p."organizationId", p.id, p."invoiceId", p.amount, p."createdAt"
FROM "PaymentEntry" p;

-- 2b. Opening receipts for amounts marked paid at entry (paidAmount − Σ payments > 0).
CREATE TEMP TABLE "_opening" ON COMMIT DROP AS
SELECT gen_random_uuid()::text AS rid, i.id AS "invoiceId", i."organizationId", i."customerId", i."invoiceDate", i."createdAt",
       i."paidAmount" - COALESCE((SELECT sum(p.amount) FROM "PaymentEntry" p WHERE p."invoiceId" = i.id), 0) AS amount
FROM "Invoice" i;
DELETE FROM "_opening" WHERE amount <= 0;

INSERT INTO "Receipt" ("id", "organizationId", "customerId", "amount", "receivedOn", "method", "reference", "notes", "isOpening", "createdAt")
SELECT rid, "organizationId", "customerId", amount, "invoiceDate", 'OTHER', NULL, 'Paid before the invoice was entered', true, "createdAt"
FROM "_opening";
INSERT INTO "ReceiptAllocation" ("id", "organizationId", "receiptId", "invoiceId", "amount", "createdAt")
SELECT gen_random_uuid()::text, "organizationId", rid, "invoiceId", amount, "createdAt" FROM "_opening";

-- 4. Verify: every invoice's allocations add up to its paidAmount.
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n FROM "Invoice" i
  WHERE i."paidAmount" <> COALESCE((SELECT sum(a.amount) FROM "ReceiptAllocation" a WHERE a."invoiceId" = i.id), 0);
  IF n > 0 THEN
    RAISE EXCEPTION 'receipt_ledger: % invoices do not match their allocations after the move', n;
  END IF;
END $$;

-- 5. Grants. App role: read/write the ledger; PaymentEntry becomes read-only history
--    (DELETE kept for local seed resets). Supabase API roles get nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Receipt", "ReceiptAllocation", "Adjustment", "CreditNote" TO cashflow_app;
    REVOKE INSERT, UPDATE ON TABLE "PaymentEntry" FROM cashflow_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "Receipt", "ReceiptAllocation", "Adjustment", "CreditNote" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "Receipt", "ReceiptAllocation", "Adjustment", "CreditNote" FROM authenticated;
  END IF;
END $$;
