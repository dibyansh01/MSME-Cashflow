/**
 * P2-T2a: receivables ledger (ADR 0012) through the real server actions, as `cashflow_app`.
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth";
import { createInvoice } from "@/app/invoices/actions";
import { addPayment } from "@/app/invoices/[id]/payment/actions";
import { getDashboardData } from "@/lib/services/dashboardService";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const APP_URL = process.env.INTEGRATION_APP_URL!;
const org = `it-ledger-${randomUUID()}`;
const customer = `it-ledger-cust-${randomUUID()}`;
const actorId = `it-ledger-actor-${randomUUID()}`;
let owner: Client;

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function newInvoice(total: string): Promise<string> {
  const id = `it-ledger-inv-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, $4, '2026-12-01', '2026-12-31', $5, $5, 'UNPAID')`,
    [id, org, customer, `L-${id.slice(-8)}`, total]
  );
  return id;
}

const pay = (invoiceId: string, amount: string, paymentDate = "2026-12-05") =>
  addPayment(null, form({ invoiceId, amount, method: "UPI", paymentDate }));

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Ledger org')`, [org]);
  await owner.query(
    `INSERT INTO "Customer" (id, "organizationId", name, "creditTerms") VALUES ($1, $2, 'Ledger customer', 30)`,
    [customer, org]
  );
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
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" = $1`, [org]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id = $1`, [org]);
  await owner.end();
});

beforeEach(() => {
  // reason: minimal NextAuth session double
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: actorId, role: "OWNER", organizationId: org, email: "o@example.com" },
  } as any);
});

describe("receipts ledger", () => {
  it("an amount paid at invoice entry becomes an opening receipt dated the invoice date", async () => {
    const invoiceNo = `L-OPEN-${randomUUID().slice(0, 8)}`;
    const res = await createInvoice(
      {},
      form({
        customerId: customer,
        invoiceNo,
        invoiceDate: "2026-12-01",
        invoiceAmount: "1000.00",
        paidAmount: "300.00",
        gstRate: "18",
        isGstInclusive: "false",
      })
    );
    expect(res).toMatchObject({ success: true });
    const { rows } = await owner.query(
      `SELECT i."paidAmount"::text AS paid, i."outstandingAmount"::text AS out, i.status::text AS status,
              r."isOpening" AS opening, r.amount::text AS amount,
              r."receivedOn" = i."invoiceDate" AS dated
         FROM "Invoice" i JOIN "ReceiptAllocation" a ON a."invoiceId" = i.id JOIN "Receipt" r ON r.id = a."receiptId"
        WHERE i."invoiceNo" = $1 AND i."organizationId" = $2`,
      [invoiceNo, org]
    );
    // 1000 + 18% = 1180; 1180 − 300 = 880
    expect(rows).toEqual([
      {
        paid: "300.00",
        out: "880.00",
        status: "PARTIAL",
        opening: true,
        amount: "300.00",
        dated: true,
      },
    ]);
  });

  it("the balance comes from the ledger: an adjustment is respected even if the cached column is stale", async () => {
    const invoiceId = await newInvoice("1000.00");
    // Written directly (no cache update), as P2-T2b's adjustment screen will do through the service.
    await owner.query(
      `INSERT INTO "Adjustment" (id, "organizationId", "invoiceId", type, amount, "adjustedOn")
       VALUES ($1, $2, $3, 'DISCOUNT', 100.00, '2026-12-02')`,
      [`it-adj-${randomUUID()}`, org, invoiceId]
    );
    expect(await pay(invoiceId, "950.00")).toEqual({
      error: expect.stringContaining("exceeds outstanding"),
    });
    expect(await pay(invoiceId, "900.00")).toMatchObject({ success: true });
    const { rows } = await owner.query(
      `SELECT "paidAmount"::text AS paid, "outstandingAmount"::text AS out, status::text AS status
         FROM "Invoice" WHERE id = $1`,
      [invoiceId]
    );
    expect(rows[0]).toEqual({ paid: "900.00", out: "0.00", status: "PAID" });
  });

  it("cached paidAmount always equals the sum of allocations", async () => {
    const inv = await newInvoice("500.00");
    await pay(inv, "100.10");
    await pay(inv, "0.01");
    await pay(inv, "399.89");
    await pay(inv, "0.01"); // refused: already paid
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM "Invoice" i
        WHERE i."organizationId" = $1
          AND i."paidAmount" <> COALESCE((SELECT sum(amount) FROM "ReceiptAllocation" a WHERE a."invoiceId" = i.id), 0)`,
      [org]
    );
    expect(rows[0].n).toBe(0);
  });

  it("dashboard collections count real receipts, not opening amounts", async () => {
    const before = await getDashboardData(
      { from: new Date("2026-12-10"), to: new Date("2026-12-10") },
      org
    );
    const inv = await newInvoice("200.00");
    await pay(inv, "75.00", "2026-12-10");
    const after = await getDashboardData(
      { from: new Date("2026-12-10"), to: new Date("2026-12-10") },
      org
    );
    expect(after.snapshot.totalCollected - before.snapshot.totalCollected).toBe(75);

    const opening = await getDashboardData(
      { from: new Date("2026-12-01"), to: new Date("2026-12-01") },
      org
    );
    expect(opening.snapshot.totalCollected).toBe(0); // the 300 opening receipt above is dated 2026-12-01
  });
});

describe("tenancy", () => {
  it("an invoice of another company is 'not found' and nothing is written", async () => {
    const otherOrg = `it-ledger-other-${randomUUID()}`;
    const otherCust = `it-ledger-ocust-${randomUUID()}`;
    const otherInv = `it-ledger-oinv-${randomUUID()}`;
    await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Other')`, [otherOrg]);
    await owner.query(
      `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Other c')`,
      [otherCust, otherOrg]
    );
    await owner.query(
      `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
         "invoiceAmount", "outstandingAmount", status)
       VALUES ($1, $2, $3, 'O-1', now(), now(), 100, 100, 'UNPAID')`,
      [otherInv, otherOrg, otherCust]
    );
    try {
      expect(await pay(otherInv, "10.00")).toEqual({ error: "Invoice not found" });
      const { rows } = await owner.query(
        `SELECT (SELECT count(*)::int FROM "ReceiptAllocation" WHERE "invoiceId" = $1) AS a,
                (SELECT "paidAmount"::text FROM "Invoice" WHERE id = $1) AS paid`,
        [otherInv]
      );
      expect(rows[0]).toEqual({ a: 0, paid: "0.00" });
    } finally {
      await owner.query(`DELETE FROM "Invoice" WHERE id = $1`, [otherInv]);
      await owner.query(`DELETE FROM "Customer" WHERE id = $1`, [otherCust]);
      await owner.query(`DELETE FROM "Organization" WHERE id = $1`, [otherOrg]);
    }
  });

  it("refuses a payment mode outside the list", async () => {
    const inv = await newInvoice("10.00");
    const res = await addPayment(
      null,
      form({ invoiceId: inv, amount: "1.00", method: "BITCOIN", paymentDate: "2026-12-05" })
    );
    expect(res).toEqual({ error: "Choose a payment mode" });
  });
});

describe("database rules", () => {
  async function asApp<T>(fn: (db: Client) => Promise<T>): Promise<T> {
    const db = new Client({ connectionString: APP_URL });
    await db.connect();
    try {
      await db.query("BEGIN");
      await db.query(`SELECT set_config('app.current_org', $1, true)`, [org]);
      return await fn(db);
    } finally {
      await db.query("ROLLBACK").catch(() => undefined);
      await db.end();
    }
  }

  it("old PaymentEntry is read-only for the app", async () => {
    const inv = await newInvoice("10.00");
    await expect(
      asApp((db) =>
        db.query(
          `INSERT INTO "PaymentEntry" (id, "organizationId", "invoiceId", amount, method) VALUES ($1, $2, $3, 1, 'UPI')`,
          [`it-pe-${randomUUID()}`, org, inv]
        )
      )
    ).rejects.toThrow(/permission denied/);
  });

  it("ledger amounts must be positive", async () => {
    await expect(
      asApp((db) =>
        db.query(
          `INSERT INTO "Receipt" (id, "organizationId", "customerId", amount, "receivedOn", method)
           VALUES ($1, $2, $3, 0, now(), 'UPI')`,
          [`it-r-${randomUUID()}`, org, customer]
        )
      )
    ).rejects.toThrow(/Receipt_amount_positive/);
  });

  it("an invoice with receipts cannot be deleted", async () => {
    const inv = await newInvoice("10.00");
    await pay(inv, "5.00");
    await expect(
      asApp((db) => db.query(`DELETE FROM "Invoice" WHERE id = $1`, [inv]))
    ).rejects.toThrow(/foreign key/);
  });
});
