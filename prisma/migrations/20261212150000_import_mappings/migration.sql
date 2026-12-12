-- P3-T1b remembered column mappings (ADR 0005): one table, additive. Stores only the header
-- signature and the chosen column numbers, never file contents.
-- Rollback: DROP TABLE "ImportMapping"; (nothing else references it).

-- CreateTable
CREATE TABLE "ImportMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "signature" TEXT NOT NULL,
    "columns" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ImportMapping_organizationId_kind_signature_key" ON "ImportMapping"("organizationId", "kind", "signature");

-- AddForeignKey
ALTER TABLE "ImportMapping" ADD CONSTRAINT "ImportMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A header signature is bounded (the app caps it at 2,000 characters); columns is a JSON object.
ALTER TABLE "ImportMapping" ADD CONSTRAINT "ImportMapping_signature_length" CHECK (length("signature") BETWEEN 1 AND 2000);
ALTER TABLE "ImportMapping" ADD CONSTRAINT "ImportMapping_columns_object" CHECK (jsonb_typeof("columns") = 'object');

-- Row-level security (same policy as every tenant table, ADR 0001).
ALTER TABLE "ImportMapping" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation_import_mapping" ON "ImportMapping" AS PERMISSIVE FOR ALL
  USING ("organizationId" = current_setting('app.current_org', true))
  WITH CHECK ("organizationId" = current_setting('app.current_org', true));

-- Grants: the app role reads and writes; Supabase API roles get nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cashflow_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ImportMapping" TO cashflow_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "ImportMapping" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "ImportMapping" FROM authenticated;
  END IF;
END $$;
