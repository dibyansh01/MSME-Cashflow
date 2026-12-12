-- P3-T1a import framework (ADR 0005): ImportBatch, ImportRow (staging), and each imported
-- party/bill linked to its batch. Additive: new tables, nullable columns, two unique indexes.
-- CreateEnum
CREATE TYPE "ImportKind" AS ENUM ('CUSTOMER_OUTSTANDING', 'VENDOR_OUTSTANDING', 'PARTY_MASTER', 'BANK_BALANCE_CSV');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PREVIEWED', 'COMMITTED', 'ROLLED_BACK', 'DISCARDED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('READY', 'DUPLICATE', 'SKIPPED', 'ERROR');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "externalRef" TEXT,
ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "VendorInvoice" ADD COLUMN     "externalRef" TEXT,
ADD COLUMN     "importBatchId" TEXT;

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PREVIEWED',
    "fileName" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "readyCount" INTEGER NOT NULL,
    "readyTotal" DECIMAL(14,2) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMP(3),
    "committedById" TEXT,
    "rolledBackAt" TIMESTAMP(3),
    "rolledBackById" TEXT,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "status" "ImportRowStatus" NOT NULL,
    "data" JSONB,
    "message" TEXT,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportBatch_organizationId_createdAt_idx" ON "ImportBatch"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ImportRow_organizationId_idx" ON "ImportRow"("organizationId");

-- CreateIndex
CREATE INDEX "ImportRow_batchId_rowNumber_idx" ON "ImportRow"("batchId", "rowNumber");

-- CreateIndex (rollback and the SET NULL foreign keys look bills and parties up by batch)
CREATE INDEX "Customer_importBatchId_idx" ON "Customer"("importBatchId");
CREATE INDEX "Vendor_importBatchId_idx" ON "Vendor"("importBatchId");
CREATE INDEX "Invoice_importBatchId_idx" ON "Invoice"("importBatchId");
CREATE INDEX "VendorInvoice_importBatchId_idx" ON "VendorInvoice"("importBatchId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_organizationId_externalRef_key" ON "Invoice"("organizationId", "externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvoice_organizationId_externalRef_key" ON "VendorInvoice"("organizationId", "externalRef");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Counts can't be negative; the ready total can't be negative; a row number starts at 1.
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_counts" CHECK ("rowCount" >= 0 AND "readyCount" >= 0 AND "readyCount" <= "rowCount" AND "readyTotal" >= 0);
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_rowNumber_positive" CHECK ("rowNumber" >= 1);

-- Row-level security (same policy as every tenant table, ADR 0001).
ALTER TABLE "ImportBatch" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_import_batch" ON "ImportBatch" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));
ALTER TABLE "ImportRow" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_import_row" ON "ImportRow" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- Grants: the app role reads and writes; Supabase API roles get nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ImportBatch", "ImportRow" TO cashflow_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ImportBatch", "ImportRow" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ImportBatch", "ImportRow" FROM authenticated;
  END IF;
END $$;
