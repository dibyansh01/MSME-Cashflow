/**
 * P2-T2c: adjustments (TDS, discount, short payment, write-off) and credit notes through the
 * real server actions, as `cashflow_app` (RLS on).
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession, type Session } from "next-auth";
import { addAdjustment, addCreditNote } from "@/app/invoices/[id]/adjust/actions";
import { addPayment } from "@/app/invoices/[id]/payment/actions";
import { recordReceipt } from "@/app/receipts/actions";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-adj-${randomUUID()}`;
const otherOrg = `it-adj-other-${randomUUID()}`;
const actorId = `it-adj-actor-${randomUUID()}`;
const tag = randomUUID().slice(0, 8);
let owner: Client;
let customer: string;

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
async function newCustomer(organizationId = org): Promise<string> {
  const id = `it-adj-cust-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Adj customer')`,
    [id, organizationId]
  );
  return id;
}
// ₹10,000 + ₹1,800 GST = ₹11,800
async function newInvoice(organizationId = org, customerId = customer): Promise<string> {
  const id = `it-adj-inv-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "gstAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, $4, '2026-10-01', '2026-10-31', 10000, 1800, 11800, 'UNPAID')`,
    [id, organizationId, customerId, `A-${id.slice(-8)}`]
  );
  return id;
}
const adjust = (invoiceId: string, type: string, amount: string, date = "2026-12-01") =>
  addAdjustment(
    {},
    form({
      invoiceId,
      type,
      amount,
      date,
      ...(type === "WRITE_OFF" ? { confirmWriteOff: "on" } : {}),
    })
  );
const credit = (invoiceId: string, creditNoteNo: string, amount: string) =>
  addCreditNote({}, form({ invoiceId, creditNoteNo, amount, date: "2026-12-01" }));

async function invoice(id: string) {
  const { rows } = await owner.query(
    `SELECT "paidAmount"::text AS paid, "outstandingAmount"::text AS outstanding, status FROM "Invoice" WHERE id = $1`,
    [id]
  );
  return rows[0];
}
/** Cache = ledger for every invoice of the org, adjustments and credit notes included. */
async function cacheMatchesLedger(): Promise<number> {
  const { rows } = await owner.query(
    `SELECT count(*)::int AS bad FROM "Invoice" i,
       LATERAL (SELECT COALESCE((SELECT SUM(amount) FROM "ReceiptAllocation" WHERE "invoiceId" = i.id), 0) AS a,
                       COALESCE((SELECT SUM(amount) FROM "Adjustment" WHERE "invoiceId" = i.id), 0) AS j,
                       COALESCE((SELECT SUM(amount) FROM "CreditNote" WHERE "invoiceId" = i.id), 0) AS c) l
      WHERE i."organizationId" = $1
        AND (i."paidAmount" <> l.a OR i."outstandingAmount" <> i."invoiceAmount" + COALESCE(i."gstAmount", 0) - l.a - l.j - l.c)`,
    [org]
  );
  return rows[0].bad;
}
const count = async (table: string, invoiceId: string) =>
  (
    await owner.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "invoiceId" = $1`, [
      invoiceId,
    ])
  ).rows[0].n;

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Adj'), ($2, 'Adj other')`, [
    org,
    otherOrg,
  ]);
  customer = await newCustomer();
});

afterAll(async () => {
  if (!owner) return;
  for (const t of [
    "AuditLog",
    "ReceiptAllocation",
    "Adjustment",
    "CreditNote",
    "Receipt",
    "Invoice",
    "Customer",
  ]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});

beforeEach(() => signedInAs("ACCOUNTS"));

describe("adjustments", () => {
  it("customer pays 10,620 and deducts 1,180 TDS: invoice PAID, paid stays cash only, audited", async () => {
    const inv = await newInvoice();
    expect(
      (
        await addPayment(
          null,
          form({ invoiceId: inv, amount: "10620", method: "BANK", paymentDate: "2026-11-30" })
        )
      ).success
    ).toBe(true);
    const res = await adjust(inv, "TDS", "1180");
    expect(res.message).toMatch(/Outstanding is now ₹0\.00/);
    expect(await invoice(inv)).toEqual({ paid: "10620.00", outstanding: "0.00", status: "PAID" });
    const { rows } = await owner.query(
      `SELECT entity, action FROM "AuditLog" WHERE "organizationId" = $1 AND ("entityId" = $2 OR entity = 'Adjustment')
        ORDER BY entity`,
      [org, inv]
    );
    expect(rows.map((r) => r.entity)).toEqual(expect.arrayContaining(["Adjustment", "Invoice"]));
    expect(await cacheMatchesLedger()).toBe(0);
  });

  it("write-off of the rest → PAID; one paisa more is refused and nothing is written", async () => {
    const inv = await newInvoice();
    await addPayment(
      null,
      form({ invoiceId: inv, amount: "5000", method: "CASH", paymentDate: "2026-11-30" })
    );
    const tooMuch = await adjust(inv, "WRITE_OFF", "6800.01");
    expect(tooMuch.error).toMatch(/more than the invoice's outstanding of ₹6,800\.00/);
    expect(await count("Adjustment", inv)).toBe(0);
    expect((await adjust(inv, "WRITE_OFF", "6,800")).success).toBe(true);
    expect(await invoice(inv)).toEqual({ paid: "5000.00", outstanding: "0.00", status: "PAID" });
  });

  it("refuses a future date, 3 decimals, an unknown type, and another company's invoice", async () => {
    const inv = await newInvoice();
    expect((await adjust(inv, "DISCOUNT", "100", "2099-01-01")).error).toMatch(/future/);
    expect((await adjust(inv, "DISCOUNT", "1.005")).error).toMatch(/at most 2 decimals/);
    expect((await adjust(inv, "GST_REFUND", "100")).error).toMatch(/Choose what kind/);
    const foreign = await newInvoice(otherOrg, await newCustomer(otherOrg));
    expect((await adjust(foreign, "DISCOUNT", "100")).error).toBe("Invoice not found.");
    expect(await count("Adjustment", inv)).toBe(0);
    expect(await count("Adjustment", foreign)).toBe(0);
  });
});

describe("review follow-ups", () => {
  it("a write-off needs the confirmation box; dates before the invoice are refused", async () => {
    const inv = await newInvoice();
    const unconfirmed = await addAdjustment(
      {},
      form({ invoiceId: inv, type: "WRITE_OFF", amount: "100", date: "2026-12-01" })
    );
    expect(unconfirmed.error).toMatch(/Tick the box/);
    expect((await adjust(inv, "DISCOUNT", "100", "2026-09-30")).error).toMatch(
      /before the invoice date/
    );
    expect(await credit(inv, `CN-${tag}-early`, "100").then(() => count("CreditNote", inv))).toBe(
      1
    );
    expect(await count("Adjustment", inv)).toBe(0);
  });

  it("a refused duplicate credit note leaves the invoice and audit log untouched; case doesn't matter", async () => {
    const a = await newInvoice();
    const b = await newInvoice();
    expect((await credit(a, `cn-${tag}-case`, "100")).success).toBe(true);
    const auditBefore = (
      await owner.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1`, [
        org,
      ])
    ).rows[0].n;
    expect((await credit(b, `CN-${tag}-CASE`, "100")).error).toMatch(/already used/);
    expect(await invoice(b)).toEqual({ paid: "0.00", outstanding: "11800.00", status: "UNPAID" });
    expect(await count("CreditNote", b)).toBe(0);
    const auditAfter = (
      await owner.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1`, [
        org,
      ])
    ).rows[0].n;
    expect(auditAfter).toBe(auditBefore);
  });
});

describe("credit notes", () => {
  it("a credit note lowers outstanding; a later receipt (oldest first) uses the ledger balance", async () => {
    const c = await newCustomer();
    const inv = await newInvoice(org, c);
    expect((await credit(inv, `CN-${tag}-1`, "1180")).message).toMatch(
      /Outstanding is now ₹10,620\.00/
    );
    expect(await invoice(inv)).toEqual({
      paid: "0.00",
      outstanding: "10620.00",
      status: "PARTIAL",
    });
    const r = await recordReceipt(
      {},
      form({
        customerId: c,
        amount: "11000",
        receivedOn: "2026-12-05",
        method: "BANK",
        mode: "OLDEST_FIRST",
      })
    );
    expect(r.message).toMatch(/₹10,620\.00 applied to 1 invoice; ₹380\.00 kept on account/);
    expect(await invoice(inv)).toEqual({ paid: "10620.00", outstanding: "0.00", status: "PAID" });
    expect(await cacheMatchesLedger()).toBe(0);
  });

  it("numbers are unique per company, also when two are saved at the same moment", async () => {
    const a = await newInvoice();
    const b = await newInvoice();
    expect((await credit(a, `CN-${tag}-2`, "100")).success).toBe(true);
    expect((await credit(b, `CN-${tag}-2`, "100")).error).toMatch(/already used/);

    const results = await Promise.all([
      credit(a, `CN-${tag}-3`, "100"),
      credit(b, `CN-${tag}-3`, "100"),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(results.filter((r) => r.error?.match(/already used/))).toHaveLength(1);
    // The loser's whole transaction rolled back: two notes of ₹100 in total (CN-2 and one CN-3).
    const { rows } = await owner.query(
      `SELECT SUM("outstandingAmount")::numeric(14,2)::text AS s FROM "Invoice" WHERE id IN ($1, $2)`,
      [a, b]
    );
    expect(rows[0].s).toBe("23400.00");

    // Another company may use the same number.
    const foreignCustomer = await newCustomer(otherOrg);
    const foreign = await newInvoice(otherOrg, foreignCustomer);
    await owner.query(
      `INSERT INTO "CreditNote" (id, "organizationId", "customerId", "invoiceId", "creditNoteNo", "issuedOn", amount)
       VALUES ($1, $2, $3, $4, $5, '2026-12-01', 1)`,
      [randomUUID(), otherOrg, foreignCustomer, foreign, `CN-${tag}-4`]
    );
    expect((await credit(a, `CN-${tag}-4`, "100")).success).toBe(true);
    expect(await cacheMatchesLedger()).toBe(0);
  });
});

describe("who can adjust", () => {
  it("Owner and Accounts can; Sales, Collector and Viewer can't", async () => {
    const inv = await newInvoice();
    for (const role of ["SALES", "COLLECTOR", "VIEWER"]) {
      signedInAs(role);
      expect((await adjust(inv, "DISCOUNT", "10")).error).toMatch(/role doesn't allow/);
      expect((await credit(inv, `CN-${tag}-${role}`, "10")).error).toMatch(/role doesn't allow/);
    }
    signedInAs("OWNER");
    expect((await adjust(inv, "DISCOUNT", "10")).success).toBe(true);
    expect(await count("Adjustment", inv)).toBe(1);
    expect(await count("CreditNote", inv)).toBe(0);
  });
});
