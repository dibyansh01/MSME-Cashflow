import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    // Migrations run as the table owner. DATABASE_URL is the RLS-restricted app role
    // (cashflow_app) and cannot create tables; see docs/runbooks/migrations.md.
    url: (process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL)!,
  },
  migrations: {
    seed: "npx --yes tsx prisma/seed.ts",
  },
});
