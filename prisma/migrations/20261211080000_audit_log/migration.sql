-- Migration: 20261211080000_audit_log
-- Task: P1-T6 Audit log [HUMAN GATE]
--
-- 1. AuditLog table (append-only record of money-affecting changes) with tenant RLS.
-- 2. The app role (cashflow_app) may INSERT and SELECT audit rows, never UPDATE/DELETE/TRUNCATE.
-- 3. PaymentEntry -> Invoice and VendorPayment -> VendorInvoice: ON DELETE CASCADE -> RESTRICT,
--    so deleting a bill can no longer silently delete its payments.
-- Non-destructive: no existing row changes. Rollback SQL: docs/runbooks/migrations.md.


-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE');

-- DropForeignKey
ALTER TABLE "PaymentEntry" DROP CONSTRAINT "PaymentEntry_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "VendorPayment" DROP CONSTRAINT "VendorPayment_vendorInvoiceId_fkey";

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_at_idx" ON "AuditLog"("organizationId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_entity_entityId_idx" ON "AuditLog"("organizationId", "entity", "entityId");

-- AddForeignKey
ALTER TABLE "PaymentEntry" ADD CONSTRAINT "PaymentEntry_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorPayment" ADD CONSTRAINT "VendorPayment_vendorInvoiceId_fkey" FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Tenant isolation (same strict policy as the other tenant tables, P1-T4b)
-- ============================================================================
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_audit_log" ON "AuditLog"
  AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- ============================================================================
-- Append-only for the app. Default privileges (P1-T4b) granted UPDATE/DELETE on new
-- tables; take them back for this one. The owner (migrations) keeps full rights.
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "AuditLog" FROM cashflow_app;
    GRANT SELECT, INSERT ON TABLE "AuditLog" TO cashflow_app;
  END IF;
END
$$;
