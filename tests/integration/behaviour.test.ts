/**
 * P4-T2: customer payment behaviour from real rows, read as `cashflow_app` (RLS on).
 * What counts as a sample: fully settled, last real receipt within the lookback; write-offs and
 * opening amounts left out; the last receipt date is the settled date; other companies unseen.
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getCustomerBehaviour } from "@/lib/services/behaviourService";
import { getTenantClient } from "@/lib/db/tenant";
import { addDays, todayIST } from "@/lib/utils/date";

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-beh-${randomUUID()}`;
const otherOrg = `it-beh-other-${randomUUID()}`;
let owner: Client;
const today = todayIST();
const day = (n: number) => addDays(today, n).toISOString().slice(0, 10);

async function customer(name: string, segment: string | null = null, organizationId = org) {
  const id = `it-beh-c-${randomUUID()}`;
  await owner.query(`INSERT INTO "Customer" (id, "organizationId", name, segment) VALUES ($1, $2, $3, $4)`, [
    id,
    organizationId,
    name,
    segment,
  ]);
  return id;
}

/** An invoice due on `due` (days from today), paid by receipts on the given days. */
async function invoice(
  customerId: string,
  due: number,
  paidOn: number[],
  opts: { outstanding?: number; opening?: boolean; writeOff?: boolean; tds?: boolean; organizationId?: string } = {}
) {
  const o = opts.organizationId ?? org;
  const id = `it-beh-i-${randomUUID()}`;
  const outstanding = opts.outstanding ?? 0;
  await owner.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, $4, $5, $6, 1000, $7, $8)`,
    [id, o, customerId, `B-${id.slice(-8)}`, day(due - 30), day(due), outstanding, outstanding ? "PARTIAL" : "PAID"]
  );
  for (const [i, on] of paidOn.entries()) {
    const r = `it-beh-r-${randomUUID()}`;
    await owner.query(
      `INSERT INTO "Receipt" (id, "organizationId", "customerId", amount, "receivedOn", method, "isOpening")
       VALUES ($1, $2, $3, 500, $4, 'BANK', $5)`,
      [r, o, customerId, day(on), !!opts.opening && i === 0]
    );
    await owner.query(
      `INSERT INTO "ReceiptAllocation" (id, "organizationId", "receiptId", "invoiceId", amount) VALUES ($1, $2, $3, $4, 500)`,
      [randomUUID(), o, r, id]
    );
  }
  if (opts.writeOff || opts.tds) {
    await owner.query(
      `INSERT INTO "Adjustment" (id, "organizationId", "invoiceId", type, amount, "adjustedOn") VALUES ($1, $2, $3, $4, 500, $5)`,
      [randomUUID(), o, id, opts.writeOff ? "WRITE_OFF" : "TDS", day(paidOn.at(-1) ?? 0)]
    );
  }
}

async function promise(customerId: string, amount: number, madeOn: number, promisedFor: number) {
  await owner.query(
    `INSERT INTO "PaymentPromise" (id, "organizationId", "customerId", amount, "madeOn", "promisedFor", "createdById")
     VALUES ($1, $2, $3, $4, $5, $6, 'it-beh-user')`,
    [randomUUID(), org, customerId, amount, day(madeOn), day(promisedFor)]
  );
}

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Behaviour'), ($2, 'Other')`, [org, otherOrg]);
});

afterAll(async () => {
  if (!owner) return;
  for (const t of ["PaymentPromise", "Adjustment", "ReceiptAllocation", "Receipt", "Invoice", "Customer"]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});

describe("customer payment behaviour", () => {
  it("counts settled invoices by their last receipt; leaves out the rest", async () => {
    const a = await customer("Asha Traders", "Distributor");
    // Lags 10, -2, 25, 5, 40 (the worked example). Two receipts: the later one counts (due -50, paid -45 and -40 → 10).
    await invoice(a, -50, [-45, -40]);
    await invoice(a, -40, [-42]);
    await invoice(a, -60, [-35]);
    await invoice(a, -30, [-25]);
    await invoice(a, -80, [-40]);
    // Not samples: still owed, written off, partly paid before the app, settled over a year ago.
    await invoice(a, -20, [-1], { outstanding: 500 });
    await invoice(a, -20, [-1], { writeOff: true });
    await invoice(a, -20, [-15, -1], { opening: true });
    await invoice(a, -420, [-400]);

    const b = await customer("Bala & Co", " distributor ");
    await invoice(b, -10, [-5]);
    const fresh = await customer("New Party");
    // Promises: Bala paid ₹500 on day −5 after promising ₹500 by −4 (kept); New Party promised and paid nothing (broken);
    // one still open (not counted).
    await promise(b, 500, -8, -4);
    await promise(fresh, 100, -10, -5);
    await promise(fresh, 100, -2, 5);
    const other = await customer("Elsewhere", "Distributor", otherOrg);
    for (let i = 0; i < 3; i++) await invoice(other, -100, [-1], { organizationId: otherOrg });

    const m = await getCustomerBehaviour(getTenantClient(org), today);
    expect(m.get(a)).toMatchObject({ sampleSize: 5, medianLag: 10, p80Lag: 25, source: "CUSTOMER" });
    // One own sample: the Distributor pool (this company's only: 10, -2, 25, 5, 40, 5).
    expect(m.get(b)).toMatchObject({ sampleSize: 1, source: "SEGMENT", medianLag: 8, p80Lag: 25 });
    // No segment, no history: the whole company's lags.
    expect(m.get(fresh)).toMatchObject({ sampleSize: 0, source: "ORG", medianLag: 8 });
    expect(m.has(other)).toBe(false);
    expect(m.get(a)!.promises).toEqual({ kept: 0, broken: 0, reliability: null, trusted: false });
    expect(m.get(b)!.promises).toMatchObject({ kept: 1, broken: 0, reliability: 1, trusted: false });
    expect(m.get(fresh)!.promises).toMatchObject({ kept: 0, broken: 1, reliability: 0 });
  });

  it("each company is computed on its own rows only", async () => {
    // A TDS deduction is not a write-off: the invoice still counts.
    const t = await customer("TDS Party", null, otherOrg);
    for (const due of [-30, -20, -10]) await invoice(t, due, [due + 2], { tds: true, organizationId: otherOrg });
    const m = await getCustomerBehaviour(getTenantClient(otherOrg), today);
    expect([...m.values()].map((x) => x.source)).toEqual(["CUSTOMER", "CUSTOMER"]);
    expect(m.get(t)).toMatchObject({ sampleSize: 3, medianLag: 2 });
    const empty = await getCustomerBehaviour(getTenantClient(`it-beh-none-${randomUUID()}`), today);
    expect(empty.size).toBe(0);
  });
});
