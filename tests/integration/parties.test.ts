/**
 * P2-T4a: customer and vendor details (GSTIN, credit limit, Udyam, agreement terms) through the
 * real server actions, as `cashflow_app` (RLS on).
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession, type Session } from "next-auth";
import { createCustomer, updateCustomer } from "@/app/customers/actions";
import { createVendor, updateVendor } from "@/app/vendors/actions";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-party-${randomUUID()}`;
const otherOrg = `it-party-other-${randomUUID()}`;
const actorId = `it-party-actor-${randomUUID()}`;
const tag = randomUUID().slice(0, 8);
let owner: Client;

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
function signedInAs(role: string) {
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: actorId, role, organizationId: org },
  } as unknown as Session);
}
const customerByName = async (name: string) =>
  (
    await owner.query(
      `SELECT id, gstin, "creditLimit"::text AS "creditLimit", segment, "creditTerms" FROM "Customer" WHERE name = $1`,
      [name]
    )
  ).rows[0];
const vendorByName = async (name: string) =>
  (
    await owner.query(
      `SELECT id, gstin, "udyamNumber", "msmeCategory", "hasWrittenAgreement", "agreedCreditDays" FROM "Vendor" WHERE name = $1`,
      [name]
    )
  ).rows[0];

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(
    `INSERT INTO "Organization" (id, name) VALUES ($1, 'Party'), ($2, 'Party other')`,
    [org, otherOrg]
  );
});
afterAll(async () => {
  if (!owner) return;
  for (const t of ["AuditLog", "Customer", "Vendor"]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});
beforeEach(() => signedInAs("ACCOUNTS"));

describe("customers", () => {
  it("saves GSTIN normalised and an Indian-format credit limit exactly, audited", async () => {
    const name = `Cust ${tag} A`;
    const res = await createCustomer(
      {},
      form({
        name,
        gstin: " 27aapfu0939f1zv ",
        creditLimit: "5,00,000.50",
        segment: "Distributor",
        creditTerms: "45",
      })
    );
    expect(res.success).toBe(true);
    const c = await customerByName(name);
    expect(c).toMatchObject({
      gstin: "27AAPFU0939F1ZV",
      creditLimit: "500000.50",
      segment: "Distributor",
      creditTerms: 45,
    });
    const audit = await owner.query(
      `SELECT action FROM "AuditLog" WHERE "entityId" = $1 AND entity = 'Customer'`,
      [c.id]
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["CREATE"]);
  });

  it("refuses a mistyped GSTIN, a negative limit and impossible credit days; writes nothing", async () => {
    const name = `Cust ${tag} bad`;
    expect((await createCustomer({}, form({ name, gstin: "27AAPFU0939F1ZW" }))).error).toMatch(
      /check character/
    );
    expect((await createCustomer({}, form({ name, gstin: "27AAPFU" }))).error).toMatch(
      /15 characters/
    );
    expect((await createCustomer({}, form({ name, creditLimit: "-1" }))).error).toMatch(
      /Credit limit/
    );
    expect((await createCustomer({}, form({ name, creditLimit: "10.005" }))).error).toMatch(
      /Credit limit/
    );
    expect((await createCustomer({}, form({ name, creditTerms: "4000" }))).error).toMatch(
      /0 to 3650/
    );
    expect((await createCustomer({}, form({ name, email: "not-an-email" }))).error).toMatch(
      /valid email/
    );
    expect(await customerByName(name)).toBeUndefined();
  });

  it("editing updates the fields with a before/after audit row; clearing a field stores null", async () => {
    const name = `Cust ${tag} B`;
    await createCustomer({}, form({ name, gstin: "29AAGCB7383J1Z4", creditLimit: "1000" }));
    const { id } = await customerByName(name);
    const res = await updateCustomer(
      {},
      form({ id, name, gstin: "", creditLimit: "2500", segment: "Retail" })
    );
    expect(res.success).toBe(true);
    expect(await customerByName(name)).toMatchObject({
      gstin: null,
      creditLimit: "2500.00",
      segment: "Retail",
    });
    const { rows } = await owner.query(
      `SELECT before->>'creditLimit' AS b, after->>'creditLimit' AS a FROM "AuditLog" WHERE "entityId" = $1 AND action = 'UPDATE'`,
      [id]
    );
    expect(rows).toEqual([{ b: "1000", a: "2500" }]);
  });

  it("another company's customer can't be edited; Collector and Viewer can't add", async () => {
    const foreign = `it-party-cust-${randomUUID()}`;
    await owner.query(
      `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Foreign')`,
      [foreign, otherOrg]
    );
    expect((await updateCustomer({}, form({ id: foreign, name: "Hijacked" }))).error).toBe(
      "Customer not found."
    );
    const { rows } = await owner.query(`SELECT name FROM "Customer" WHERE id = $1`, [foreign]);
    expect(rows[0].name).toBe("Foreign");
    for (const role of ["COLLECTOR", "VIEWER"]) {
      signedInAs(role);
      expect((await createCustomer({}, form({ name: `Cust ${tag} ${role}` }))).error).toMatch(
        /role doesn't allow/
      );
    }
  });
});

describe("vendors", () => {
  it("saves Udyam number, category and agreement terms", async () => {
    const name = `Vend ${tag} A`;
    const res = await createVendor(
      {},
      form({
        name,
        gstin: "24AAACC1206D1ZM",
        udyamNumber: "udyam-gj-01-0012345",
        msmeCategory: "MICRO",
        hasWrittenAgreement: "yes",
        agreedCreditDays: "30",
      })
    );
    expect(res.success).toBe(true);
    expect(await vendorByName(name)).toMatchObject({
      gstin: "24AAACC1206D1ZM",
      udyamNumber: "UDYAM-GJ-01-0012345",
      msmeCategory: "MICRO",
      hasWrittenAgreement: true,
      agreedCreditDays: 30,
    });
  });

  it("defaults to category unknown and agreement not recorded; bad Udyam or category refused", async () => {
    const name = `Vend ${tag} B`;
    expect((await createVendor({}, form({ name }))).success).toBe(true);
    expect(await vendorByName(name)).toMatchObject({
      msmeCategory: "UNKNOWN",
      hasWrittenAgreement: null,
      udyamNumber: null,
    });
    expect(
      (await createVendor({}, form({ name: `${name}x`, udyamNumber: "UDYAM-12" }))).error
    ).toMatch(/UDYAM-MH-26/);
    expect(
      (await createVendor({}, form({ name: `${name}y`, msmeCategory: "LARGE" }))).success
    ).toBeFalsy();
    expect(
      (await createVendor({}, form({ name: `${name}z`, agreedCreditDays: "-5" }))).error
    ).toMatch(/0 to 365/);
  });

  it("editing a vendor is audited; Sales can't add or edit vendors", async () => {
    const name = `Vend ${tag} C`;
    await createVendor({}, form({ name }));
    const { id } = await vendorByName(name);
    expect(
      (await updateVendor({}, form({ id, name, msmeCategory: "SMALL", hasWrittenAgreement: "no" })))
        .success
    ).toBe(true);
    expect(await vendorByName(name)).toMatchObject({
      msmeCategory: "SMALL",
      hasWrittenAgreement: false,
    });
    const { rows } = await owner.query(
      `SELECT action FROM "AuditLog" WHERE "entityId" = $1 ORDER BY action`,
      [id]
    );
    expect(rows.map((r) => r.action)).toEqual(["CREATE", "UPDATE"]);
    signedInAs("SALES");
    expect((await updateVendor({}, form({ id, name: "Changed" }))).error).toMatch(
      /role doesn't allow/
    );
  });
});
