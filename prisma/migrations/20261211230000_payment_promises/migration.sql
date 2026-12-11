-- P2-T5a: payment promises. New table only; nothing existing changes.
-- Rollback (docs/runbooks/migrations.md): DROP TABLE "PaymentPromise";

-- CreateTable
CREATE TABLE "PaymentPromise" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "followUpId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "madeOn" TIMESTAMP(3) NOT NULL,
    "promisedFor" TIMESTAMP(3) NOT NULL,
    "assigneeId" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentPromise_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentPromise_organizationId_promisedFor_idx" ON "PaymentPromise"("organizationId", "promisedFor");

-- CreateIndex
CREATE INDEX "PaymentPromise_organizationId_customerId_idx" ON "PaymentPromise"("organizationId", "customerId");

-- AddForeignKey
ALTER TABLE "PaymentPromise" ADD CONSTRAINT "PaymentPromise_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPromise" ADD CONSTRAINT "PaymentPromise_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPromise" ADD CONSTRAINT "PaymentPromise_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPromise" ADD CONSTRAINT "PaymentPromise_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Amount must be positive; a promise can't be due before it was made.
ALTER TABLE "PaymentPromise" ADD CONSTRAINT "PaymentPromise_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "PaymentPromise" ADD CONSTRAINT "PaymentPromise_dates" CHECK ("promisedFor" >= "madeOn");

-- Row-level security (same policy as every tenant table, ADR 0001).
ALTER TABLE "PaymentPromise" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_payment_promise" ON "PaymentPromise" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- Grants: the app role reads and writes; Supabase API roles get nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PaymentPromise" TO cashflow_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "PaymentPromise" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "PaymentPromise" FROM authenticated;
  END IF;
END $$;
