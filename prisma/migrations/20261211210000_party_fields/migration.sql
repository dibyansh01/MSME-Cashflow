-- P2-T4a: party fields (plan C12/C13). Adds columns only; existing rows get NULL / 'UNKNOWN'.
-- Rollback (docs/runbooks/migrations.md):
--   ALTER TABLE "Customer" DROP COLUMN "creditLimit", DROP COLUMN "gstin", DROP COLUMN "segment";
--   ALTER TABLE "Vendor" DROP COLUMN "agreedCreditDays", DROP COLUMN "gstin", DROP COLUMN "hasWrittenAgreement",
--     DROP COLUMN "msmeCategory", DROP COLUMN "udyamNumber";
--   DROP TYPE "MsmeCategory";

-- CreateEnum
CREATE TYPE "MsmeCategory" AS ENUM ('MICRO', 'SMALL', 'MEDIUM', 'NONE', 'UNKNOWN');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "creditLimit" DECIMAL(14,2),
ADD COLUMN     "gstin" TEXT,
ADD COLUMN     "segment" TEXT;

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "agreedCreditDays" INTEGER,
ADD COLUMN     "gstin" TEXT,
ADD COLUMN     "hasWrittenAgreement" BOOLEAN,
ADD COLUMN     "msmeCategory" "MsmeCategory" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "udyamNumber" TEXT;

-- Guard rails the app also checks.
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_creditLimit_nonneg" CHECK ("creditLimit" IS NULL OR "creditLimit" >= 0);
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_agreedCreditDays_range" CHECK ("agreedCreditDays" IS NULL OR ("agreedCreditDays" >= 0 AND "agreedCreditDays" <= 365));
