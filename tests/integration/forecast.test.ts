/**
 * P4-T3: the forecast service wires real rows into the pure forecast, read as `cashflow_app` (RLS on).
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getForecast } from "@/lib/services/forecastService";
import { getTenantClient } from "@/lib/db/tenant";
import { add, formatINR, zero } from "@/lib/money";
import { addDays, diffDays, parseDateOnly } from "@/lib/utils/date";

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-fc-${randomUUID()}`;
const otherOrg = `it-fc-other-${randomUUID()}`;
let owner: Client;
// A fixed Wednesday, so week boundaries and monthly dates never depend on the day the test runs.
const today = parseDateOnly("2027-01-13")!;
const day = (n: number) => addDays(today, n).toISOString().slice(0, 10);

async function seed(o: string, scale: number) {
  const c = `it-fc-c-${randomUUID()}`;
  const v = `it-fc-v-${randomUUID()}`;
  await owner.query(`INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Forecast customer')`, [c, o]);
  await owner.query(`INSERT INTO "Vendor" (id, "organizationId", name) VALUES ($1, $2, 'Forecast vendor')`, [v, o]);
  const inv = async (due: number, amount: number, outstanding: number) => {
    const id = `it-fc-i-${randomUUID()}`;
    await owner.query(
      `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate", "invoiceAmount", "outstandingAmount", status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, o, c, `F-${id.slice(-8)}`, day(due - 30), day(due), amount, outstanding, outstanding === amount ? "UNPAID" : "PARTIAL"]
    );
    return id;
  };
  await inv(-20, 50000 * scale, 50000 * scale); // overdue
  const named = await inv(10, 30000 * scale, 12000.5 * scale); // part paid
  await inv(200, 1000 * scale, 1000 * scale); // after the 13 weeks
  await inv(5, 7000 * scale, 0); // paid: ignored
  for (const [due, amount] of [
    [-3, 60000],
    [20, 25000],
  ]) {
    await owner.query(
      `INSERT INTO "VendorInvoice" (id, "organizationId", "vendorId", "invoiceNo", "invoiceDate", "dueDate", "invoiceAmount", "outstandingAmount", status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'UNPAID')`,
      [randomUUID(), o, v, `VB-${randomUUID().slice(0, 8)}`, day(due - 30), day(due), amount * scale]
    );
  }
  await owner.query(
    `INSERT INTO "BankBalanceSnapshot" (id, "organizationId", "accountLabel", "asOf", balance, "createdById")
     VALUES ($1, $2, 'HDFC', $3, $4, 'it-fc-user')`,
    [randomUUID(), o, day(-1), 100000 * scale]
  );
  for (const [first, active] of [
    [day(1), true],
    [day(2), false],
  ] as const) {
    await owner.query(
      `INSERT INTO "Commitment" (id, "organizationId", label, kind, amount, frequency, "firstDueOn", active, "createdById", "updatedAt")
       VALUES ($1, $2, 'Salary', 'SALARY', $3, 'MONTHLY', $4, $5, 'it-fc-user', now())`,
      [randomUUID(), o, 30000 * scale, first, active]
    );
  }
  // ₹3,000 received and not applied (on account): already in the bank.
  await owner.query(
    `INSERT INTO "Receipt" (id, "organizationId", "customerId", amount, "receivedOn", method) VALUES ($1, $2, $3, $4, $5, 'BANK')`,
    [randomUUID(), o, c, 3000 * scale, day(-2)]
  );
  // An open promise from a customer with no promise record yet: not relied on.
  await owner.query(
    `INSERT INTO "PaymentPromise" (id, "organizationId", "customerId", "invoiceId", amount, "madeOn", "promisedFor", "createdById")
     VALUES ($1, $2, $3, $4, 5000, $5, $6, 'it-fc-user')`,
    [randomUUID(), o, c, named, day(0), day(3)]
  );
}

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Forecast'), ($2, 'Other')`, [org, otherOrg]);
  await seed(org, 1);
  await seed(otherOrg, 7);
});

afterAll(async () => {
  if (!owner) return;
  for (const t of ["PaymentPromise", "Receipt", "Commitment", "BankBalanceSnapshot", "VendorInvoice", "Vendor", "Invoice", "Customer"]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});

describe("cash forecast from stored rows", () => {
  it("every open amount lands in a week or after the 13 weeks; own company only", async () => {
    const f = await getForecast(getTenantClient(org), today);
    const sum = (k: "receipts" | "receiptsConservative" | "payments" | "commitments") => f.weeks.reduce((s, w) => add(s, w[k]), zero());
    expect(formatINR(f.opening)).toBe("₹1,00,000.00");
    // Owed 63,000.50 less 3,000 on account.
    expect(formatINR(add(sum("receipts"), f.afterHorizon.receipts))).toBe("₹60,000.50");
    expect(formatINR(add(sum("receiptsConservative"), f.afterHorizon.receiptsConservative))).toBe("₹60,000.50");
    expect(formatINR(f.onAccountUsed)).toBe("₹3,000.00");
    expect(formatINR(f.afterHorizon.receipts)).toBe("₹1,000.00");
    expect(formatINR(sum("payments"))).toBe("₹85,000.00");
    // The overdue bill is paid this week; the other on its due date (today + 20).
    const dueWeek = Math.floor(diffDays(f.weeks[0].start, addDays(today, 20)) / 7);
    expect(f.weeks.map((w) => w.payments.toFixed(0)).filter((x) => x !== "0")).toEqual(dueWeek === 0 ? ["85000"] : ["60000", "25000"]);
    expect(f.weeks[dueWeek].payments.gte(25000)).toBe(true);
    // Monthly salary from 14 Jan: 14 Jan, 14 Feb, 14 Mar (week 13 ends 11 Apr) (the stopped one is left out).
    expect(formatINR(sum("commitments"))).toBe("₹90,000.00");
    expect([f.promisesUsedFor, f.promisesIgnoredFor]).toEqual([0, 1]);
    const last = f.weeks[12];
    expect(formatINR(last.closing)).toBe(formatINR(add(f.opening, sum("receipts")).sub(sum("payments")).sub(sum("commitments"))));
  });

  it("an empty company: ₹0 and no balance date", async () => {
    const f = await getForecast(getTenantClient(`it-fc-none-${randomUUID()}`), today);
    expect(f.openingAsOf).toBeNull();
    expect(f.weeks.every((w) => w.closing.isZero())).toBe(true);
  });
});
