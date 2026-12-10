import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROLES } from "@/lib/auth/permissions";

let owner: Client;
beforeAll(async () => {
  owner = new Client({ connectionString: process.env.INTEGRATION_OWNER_URL });
  await owner.connect();
});
afterAll(async () => owner?.end());

describe("P1-T5 schema", () => {
  it("Membership.role is the Role enum with exactly the app's roles", async () => {
    const col = await owner.query(
      `SELECT udt_name FROM information_schema.columns
        WHERE table_name = 'Membership' AND column_name = 'role'`
    );
    expect(col.rows[0].udt_name).toBe("Role");
    const labels = await owner.query(
      `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'Role' ORDER BY e.enumsortorder`
    );
    expect(labels.rows.map((r) => r.enumlabel)).toEqual([...ROLES]);
  });

  it("rejects a membership with an unknown role", async () => {
    await expect(owner.query(`SELECT 'ADMIN'::"Role"`)).rejects.toThrow(
      /invalid input value for enum/
    );
  });

  it("User.role is nullable (deprecated)", async () => {
    const { rows } = await owner.query(
      `SELECT is_nullable FROM information_schema.columns
        WHERE table_name = 'User' AND column_name = 'role'`
    );
    expect(rows[0].is_nullable).toBe("YES");
  });
});
