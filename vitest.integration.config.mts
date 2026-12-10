import { defineConfig } from "vitest/config";
import path from "path";

// Integration tests run against a real PostgreSQL test database (name must end in `_test`).
// Required env: INTEGRATION_OWNER_URL (table owner) and INTEGRATION_APP_URL (cashflow_app).
// See docs/dev-setup.md.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      // The app's shared Prisma client connects as the RLS-restricted role, exactly as in production.
      DATABASE_URL: process.env.INTEGRATION_APP_URL ?? "",
      NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET ?? "integration-test-secret",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./"),
    },
  },
});
