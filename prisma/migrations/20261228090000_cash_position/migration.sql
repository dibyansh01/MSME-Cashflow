-- P4-T1 bank balance and commitments (inputs of the 13-week forecast). Additive: two new
-- tables and two enums.
-- Rollback: DROP TABLE "Commitment"; DROP TABLE "BankBalanceSnapshot";
--           DROP TYPE "CommitmentFrequency"; DROP TYPE "CommitmentKind";

-- CreateEnum
CREATE TYPE "CommitmentKind" AS ENUM ('SALARY', 'RENT', 'EMI', 'GST', 'TDS', 'OTHER');

-- CreateEnum
CREATE TYPE "CommitmentFrequency" AS ENUM ('ONCE', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateTable
CREATE TABLE "BankBalanceSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "accountLabel" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankBalanceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Commitment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "CommitmentKind" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "frequency" "CommitmentFrequency" NOT NULL,
    "firstDueOn" DATE NOT NULL,
    "endsOn" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Commitment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankBalanceSnapshot_organizationId_accountLabel_asOf_idx" ON "BankBalanceSnapshot"("organizationId", "accountLabel", "asOf");

-- CreateIndex
CREATE INDEX "Commitment_organizationId_active_idx" ON "Commitment"("organizationId", "active");

-- AddForeignKey
ALTER TABLE "BankBalanceSnapshot" ADD CONSTRAINT "BankBalanceSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Amounts: a commitment is a positive outflow; a balance fits Decimal(14,2) either side of zero.
-- Text is bounded. A commitment can't end before it starts.
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_ends_after_start" CHECK ("endsOn" IS NULL OR "endsOn" >= "firstDueOn");
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_label_length" CHECK (length(btrim("label")) BETWEEN 1 AND 100);
ALTER TABLE "BankBalanceSnapshot" ADD CONSTRAINT "BankBalanceSnapshot_label_length" CHECK (length(btrim("accountLabel")) BETWEEN 1 AND 60);

-- Row-level security (same policy as every tenant table, ADR 0001).
ALTER TABLE "BankBalanceSnapshot" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_bank_balance" ON "BankBalanceSnapshot" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));
ALTER TABLE "Commitment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_commitment" ON "Commitment" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- Grants. Balance entries are never edited (a correction is a newer entry; a mistaken entry can
-- be removed, audited). Commitments are edited or stopped, never deleted. Supabase API roles get
-- nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    -- Default privileges (tenancy_hardening) give new tables everything: take back what isn't needed.
    REVOKE UPDATE, TRUNCATE ON TABLE "BankBalanceSnapshot" FROM cashflow_app;
    REVOKE DELETE, TRUNCATE ON TABLE "Commitment" FROM cashflow_app;
    GRANT SELECT, INSERT, DELETE ON TABLE "BankBalanceSnapshot" TO cashflow_app;
    GRANT SELECT, INSERT, UPDATE ON TABLE "Commitment" TO cashflow_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "BankBalanceSnapshot", "Commitment" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "BankBalanceSnapshot", "Commitment" FROM authenticated;
  END IF;
END $$;
