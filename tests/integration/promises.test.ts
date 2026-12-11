/**
 * P2-T5a: payment promises through the real server actions, as `cashflow_app` (RLS on).
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession, type Session } from "next-auth";
import { logPromise } from "@/app/promises/actions";
import { createFollowUpAction } from "@/app/invoices/[id]/followup/actions";
import { recordReceipt } from "@/app/receipts/actions";
import { listPromises } from "@/lib/services/promiseService";
import { getCustomerRiskSummary } from "@/lib/services/customerRiskService";
import { onAccountByCustomer } from "@/lib/services/receiptReads";
import { getTenantClient } from "@/lib/db/tenant";
import { addDays, todayIST } from "@/lib/utils/date";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-prom-${randomUUID()}`;
const otherOrg = `it-prom-other-${randomUUID()}`;
const me = `it-prom-user-${randomUUID()}`;
const outsider = `it-prom-outsider-${randomUUID()}`;
let owner: Client;

const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const today = todayIST();
const day = (n: number) => iso(addDays(today, n));

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
function signedInAs(role: string) {
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: me, role, organizationId: org },
  } as unknown as Session);
}
async function newCustomer(organizationId = org): Promise<string> {
  const id = `it-prom-cust-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Promise customer')`,
    [id, organizationId]
  );
  return id;
}
async function newInvoice(customerId: string, organizationId = org): Promise<string> {
  const id = `it-prom-inv-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, $4, $5, $5, 50000, 50000, 'UNPAID')`,
    [id, organizationId, customerId, `P-${id.slice(-8)}`, day(-60)]
  );
  return id;
}
const promise = (
  customerId: string,
  amount: string,
  madeOn: string,
  promisedFor: string,
  extra = {}
) => logPromise({}, form({ customerId, amount, madeOn, promisedFor, ...extra }));
const statusOf = async (customerId: string) =>
  (await listPromises(getTenantClient(org), { customerId })).map((p) => [
    p.status,
    p.kept.toFixed(2),
  ]);
const countFor = async (table: string, customerId: string) =>
  (
    await owner.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "customerId" = $1`, [
      customerId,
    ])
  ).rows[0].n;

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(
    `INSERT INTO "Organization" (id, name) VALUES ($1, 'Promises'), ($2, 'Other')`,
    [org, otherOrg]
  );
  for (const [id, o] of [
    [me, org],
    [outsider, otherOrg],
  ]) {
    await owner.query(`INSERT INTO "User" (id, name, email, password) VALUES ($1, $2, $3, 'x')`, [
      id,
      `User ${id.slice(-6)}`,
      `${id}@example.test`,
    ]);
    await owner.query(
      `INSERT INTO "Membership" (id, "organizationId", "userId", role) VALUES ($1, $2, $3, 'COLLECTOR')`,
      [randomUUID(), o, id]
    );
  }
});
afterAll(async () => {
  if (!owner) return;
  for (const t of [
    "AuditLog",
    "PaymentPromise",
    "FollowUp",
    "ReceiptAllocation",
    "Receipt",
    "Invoice",
    "Customer",
    "Membership",
  ]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await owner.query(`DELETE FROM "User" WHERE id IN ($1, $2)`, [me, outsider]);
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});
beforeEach(() => signedInAs("COLLECTOR"));

describe("promises", () => {
  it("kept when the money arrives by the promised date; audited", async () => {
    const c = await newCustomer();
    await newInvoice(c);
    const res = await promise(c, "50,000", day(-5), day(-1), { assigneeId: me });
    expect(res.message).toMatch(/Promise of ₹50,000\.00 by/);
    signedInAs("ACCOUNTS");
    await recordReceipt(
      {},
      form({
        customerId: c,
        amount: "50000",
        receivedOn: day(-2),
        method: "BANK",
        mode: "OLDEST_FIRST",
      })
    );
    expect(await statusOf(c)).toEqual([["KEPT", "50000.00"]]);
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1 AND entity = 'PaymentPromise' AND "actorId" = $2`,
      [org, me]
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });

  it("broken when the date passed without the money; open while the date is ahead", async () => {
    const c = await newCustomer();
    await promise(c, "1000", day(-10), day(-3));
    await promise(c, "2000", day(0), day(5));
    expect(await statusOf(c)).toEqual([
      ["BROKEN", "0.00"],
      ["OPEN", "0.00"],
    ]);
  });

  it("refuses bad dates, another customer's invoice, an outsider as assignee, another company's customer", async () => {
    const c = await newCustomer();
    const other = await newCustomer();
    const theirInvoice = await newInvoice(other);
    expect((await promise(c, "100", day(1), day(2))).error).toMatch(/can't be in the future/);
    expect((await promise(c, "100", day(0), day(-1))).error).toMatch(
      /before the day the promise was made/
    );
    expect((await promise(c, "0", day(0), day(1))).error).toMatch(/greater than zero/);
    expect((await promise(c, "1e3", day(0), day(1))).error).toMatch(/valid amount/);
    expect((await promise(c, "100", day(0), day(1), { invoiceId: theirInvoice })).error).toMatch(
      /isn't this customer's/
    );
    expect((await promise(c, "100", day(0), day(1), { assigneeId: outsider })).error).toMatch(
      /from your team/
    );
    const foreign = await newCustomer(otherOrg);
    expect((await promise(foreign, "100", day(0), day(1))).error).toBe("Customer not found.");
    expect(await countFor("PaymentPromise", c)).toBe(0);
  });

  it("Viewer can't log a promise", async () => {
    const c = await newCustomer();
    signedInAs("VIEWER");
    expect((await promise(c, "100", day(0), day(1))).error).toMatch(/role doesn't allow/);
  });
});

describe("follow-up marked 'Promised to pay'", () => {
  it("saves the follow-up and the promise together", async () => {
    const c = await newCustomer();
    const inv = await newInvoice(c);
    const res = await createFollowUpAction(
      inv,
      {},
      form({
        method: "CALL",
        status: "PROMISED",
        promiseAmount: "20,000",
        promisedFor: day(3),
        nextFollowUpOn: day(3),
      })
    );
    expect(res.success).toBe(true);
    const { rows } = await owner.query(
      `SELECT p.amount::text, p."invoiceId", p."assigneeId", f.status FROM "PaymentPromise" p JOIN "FollowUp" f ON f.id = p."followUpId" WHERE p."customerId" = $1`,
      [c]
    );
    expect(rows).toEqual([
      { amount: "20000.00", invoiceId: inv, assigneeId: me, status: "PROMISED" },
    ]);
  });

  it("needs amount and date; a refused promise saves no follow-up either", async () => {
    const c = await newCustomer();
    const inv = await newInvoice(c);
    expect(
      (await createFollowUpAction(inv, {}, form({ method: "CALL", status: "PROMISED" }))).error
    ).toMatch(/amount they promised/);
    const past = await createFollowUpAction(
      inv,
      {},
      form({ method: "CALL", status: "PROMISED", promiseAmount: "100", promisedFor: day(-1) })
    );
    expect(past.error).toMatch(/before the day the promise was made/);
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM "FollowUp" WHERE "invoiceId" = $1`,
      [inv]
    );
    expect(rows[0].n).toBe(0);
    // Other outcomes need no promise
    expect(
      (await createFollowUpAction(inv, {}, form({ method: "WHATSAPP", status: "NO_RESPONSE" })))
        .success
    ).toBe(true);
    expect(await countFor("PaymentPromise", c)).toBe(0);
  });
});

describe("customer risk from promises (P2-T5b)", () => {
  async function followUp(invoiceId: string, nextOn: string): Promise<string> {
    const id = `it-prom-fu-${randomUUID()}`;
    await owner.query(
      `INSERT INTO "FollowUp" (id, "organizationId", "invoiceId", method, status, "nextFollowUpOn")
       VALUES ($1, $2, $3, 'CALL', 'PROMISED', $4)`,
      [id, org, invoiceId, nextOn]
    );
    return id;
  }
  async function loggedPromise(
    customerId: string,
    made: string,
    due: string,
    followUpId: string | null
  ) {
    await owner.query(
      `INSERT INTO "PaymentPromise" (id, "organizationId", "customerId", "followUpId", amount, "madeOn", "promisedFor", "createdById")
       VALUES ($1, $2, $3, $4, 1000, $5, $6, $7)`,
      [`it-prom-p-${randomUUID()}`, org, customerId, followUpId, made, due, me]
    );
  }
  const riskOf = async (customerId: string) =>
    (await getCustomerRiskSummary(org)).find((r) => r.customerId === customerId)!;

  it("two broken logged promises → HIGH; a follow-up with a logged promise isn't counted twice", async () => {
    const c = await newCustomer();
    const inv = await newInvoice(c); // 60 days overdue: MEDIUM on its own
    const fu = await followUp(inv, day(-5));
    await loggedPromise(c, day(-8), day(-5), fu);
    expect(await riskOf(c)).toMatchObject({ brokenPromises: 1, keptPromises: 0, risk: "MEDIUM" });
    await loggedPromise(c, day(-4), day(-2), null);
    expect(await riskOf(c)).toMatchObject({ brokenPromises: 2, brokenPercent: 100, risk: "HIGH" });
  });

  it("legacy follow-up promises still count; kept promises lower the share", async () => {
    const c = await newCustomer();
    const inv = await newInvoice(c);
    await followUp(inv, day(-20));
    await followUp(inv, day(-15));
    expect(await riskOf(c)).toMatchObject({ brokenPromises: 2, risk: "HIGH" });
    for (const n of [-30, -25, -12]) {
      await loggedPromise(c, day(n - 2), day(n), null);
      await owner.query(
        `INSERT INTO "Receipt" (id, "organizationId", "customerId", amount, "receivedOn", method)
         VALUES ($1, $2, $3, 1000, $4, 'BANK')`,
        [`it-prom-r-${randomUUID()}`, org, c, day(n)]
      );
    }
    expect(await riskOf(c)).toMatchObject({
      brokenPromises: 2,
      keptPromises: 3,
      brokenPercent: 40,
      risk: "MEDIUM",
    });
  });
});

describe("customer page reads (P2-T7a)", () => {
  it("risk for one customer only; money on account per customer, other company's hidden", async () => {
    const c = await newCustomer();
    const other = await newCustomer();
    const foreign = await newCustomer(otherOrg);
    const receipt = async (customerId: string, amount: string, organizationId = org) =>
      owner.query(
        `INSERT INTO "Receipt" (id, "organizationId", "customerId", amount, "receivedOn", method)
         VALUES ($1, $2, $3, $4, $5, 'BANK')`,
        [`it-prom-r-${randomUUID()}`, organizationId, customerId, amount, day(-1)]
      );
    await receipt(c, "2500.50");
    await receipt(foreign, "9999.00", otherOrg);

    const one = await getCustomerRiskSummary(org, c);
    expect(one.map((r) => r.customerId)).toEqual([c]);

    const m = await onAccountByCustomer(getTenantClient(org), [c, other, foreign]);
    expect([m.get(c)!.toFixed(2), m.get(other)!.toFixed(2), m.get(foreign)!.toFixed(2)]).toEqual([
      "2500.50",
      "0.00",
      "0.00",
    ]);
  });
});
