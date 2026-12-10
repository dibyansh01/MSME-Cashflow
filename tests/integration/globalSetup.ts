import { execSync } from "node:child_process";
import { Client } from "pg";

/**
 * Prepares the integration-test database:
 * 1. refuses to run unless both URLs point at a database whose name ends in `_test`;
 * 2. applies all migrations as the table owner (`prisma migrate deploy`);
 * 3. enables login for `cashflow_app` with the password from INTEGRATION_APP_URL.
 */
export default async function setup() {
  const ownerUrl = process.env.INTEGRATION_OWNER_URL;
  const appUrl = process.env.INTEGRATION_APP_URL;
  if (!ownerUrl || !appUrl) {
    throw new Error(
      "Integration tests need INTEGRATION_OWNER_URL and INTEGRATION_APP_URL. See docs/dev-setup.md."
    );
  }

  for (const [name, url] of [
    ["INTEGRATION_OWNER_URL", ownerUrl],
    ["INTEGRATION_APP_URL", appUrl],
  ] as const) {
    const dbName = new URL(url).pathname.replace(/^\//, "");
    if (!dbName.endsWith("_test")) {
      throw new Error(
        `${name} must point at a database whose name ends in "_test" (got "${dbName}").`
      );
    }
  }

  const app = new URL(appUrl);
  if (decodeURIComponent(app.username) !== "cashflow_app") {
    throw new Error("INTEGRATION_APP_URL must connect as the cashflow_app role.");
  }

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, MIGRATION_DATABASE_URL: ownerUrl, DATABASE_URL: ownerUrl },
  });

  const owner = new Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    const password = owner.escapeLiteral(decodeURIComponent(app.password));
    await owner.query(`ALTER ROLE cashflow_app LOGIN PASSWORD ${password}`);
  } finally {
    await owner.end();
  }
}
