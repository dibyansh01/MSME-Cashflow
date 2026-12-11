/**
 * P2-T2b: one receipt across several invoices, money on account, applying it later —
 * through the real server actions, as `cashflow_app` (RLS on).
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession, type Session } from "next-auth";
import { applyOnAccount, recordReceipt } from "@/app/receipts/actions";
import { addPayment } from "@/app/invoices/[id]/payment/actions";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-rcpt-${randomUUID()}`;
const otherOrg = `it-rcpt-other-${randomUUID()}`;
const actorId = `it-rcpt-actor-${randomUUID()}`;
let owner: Client;

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
function signedInAs(role: string, organizationId = org) {
  // reason: minimal NextAuth session double
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: actorId, role, organizationId },
  } as unknown as Session);
}

async function newCustomer(organizationId = org): Promise<string> {
  const id = `it-rcpt-cust-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Receipt customer')`,
    [id, organizationId]
  );
  return id;
}
async function newInvoice(
  customerId: string,
  total: string,
  due: string,
  organizationId = org
): Promise<string> {
  const id = `it-rcpt-inv-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, $4, '2026-10-01', $5, $6, $6, 'UNPAID')`,
    [id, organizationId, customerId, `R-${id.slice(-8)}`, due, total]
  );
  return id;
}
const receive = (
  customerId: string,
  amount: string,
  mode: string,
  extra: Record<string, string> = {}
) =>
  recordReceipt(
    {},
    form({ customerId, amount, receivedOn: "2026-12-10", method: "BANK", mode, ...extra })
  );

async function invoice(id: string) {
  const { rows } = await owner.query(
    `SELECT "paidAmount"::text AS paid, "outstandingAmount"::text AS outstanding, status FROM "Invoice" WHERE id = $1`,
    [id]
  );
  return rows[0];
}
async function allocated(receiptId: string): Promise<string> {
  const { rows } = await owner.query(
    `SELECT COALESCE(SUM(amount), 0)::numeric(14,2)::text AS s FROM "ReceiptAllocation" WHERE "receiptId" = $1`,
    [receiptId]
  );
  return rows[0].s;
}
const receiptCount = async (customerId: string) =>
  (
    await owner.query(`SELECT count(*)::int AS n FROM "Receipt" WHERE "customerId" = $1`, [
      customerId,
    ])
  ).rows[0].n;

/** Every invoice of the org: cached paidAmount = Σ allocations and outstanding = total − settled. */
async function cacheMatchesLedger(): Promise<number> {
  const { rows } = await owner.query(
    `SELECT count(*)::int AS bad FROM "Invoice" i
      WHERE i."organizationId" = $1 AND (
        i."paidAmount" <> COALESCE((SELECT SUM(amount) FROM "ReceiptAllocation" a WHERE a."invoiceId" = i.id), 0)
        OR i."outstandingAmount" <> i."invoiceAmount" + COALESCE(i."gstAmount", 0)
             - COALESCE((SELECT SUM(amount) FROM "ReceiptAllocation" a WHERE a."invoiceId" = i.id), 0))`,
    [org]
  );
  return rows[0].bad;
}

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(
    `INSERT INTO "Organization" (id, name) VALUES ($1, 'Receipts'), ($2, 'Other')`,
    [org, otherOrg]
  );
});

afterAll(async () => {
  if (!owner) return;
  for (const t of ["AuditLog", "ReceiptAllocation", "Receipt", "Invoice", "Customer"]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});

beforeEach(() => signedInAs("OWNER"));

describe("one receipt, several invoices", () => {
  it("oldest first: pays the earliest due in full, part-pays the next, audited", async () => {
    const c = await newCustomer();
    const late = await newInvoice(c, "2360.00", "2026-12-15");
    const oldest = await newInvoice(c, "11800.00", "2026-10-31");
    const middle = await newInvoice(c, "5900.00", "2026-11-15");

    const res = await receive(c, "15000", "OLDEST_FIRST");
    expect(res.success).toBe(true);
    expect(res.message).toMatch(/applied to 2 invoices/);
    expect(await invoice(oldest)).toEqual({
      paid: "11800.00",
      outstanding: "0.00",
      status: "PAID",
    });
    expect(await invoice(middle)).toEqual({
      paid: "3200.00",
      outstanding: "2700.00",
      status: "PARTIAL",
    });
    expect(await invoice(late)).toEqual({ paid: "0.00", outstanding: "2360.00", status: "UNPAID" });
    expect(await allocated(res.receiptId!)).toBe("15000.00");
    expect(await cacheMatchesLedger()).toBe(0);

    const audit = await owner.query(
      `SELECT entity, count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1 AND "actorId" = $2
        AND ("entityId" = $3 OR "entityId" IN ($4, $5) OR entity = 'ReceiptAllocation') GROUP BY entity ORDER BY entity`,
      [org, actorId, res.receiptId, oldest, middle]
    );
    const counts = Object.fromEntries(audit.rows.map((r) => [r.entity, r.n]));
    expect(counts.Receipt).toBe(1);
    expect(counts.Invoice).toBe(2);
    expect(counts.ReceiptAllocation).toBeGreaterThanOrEqual(2);
  });

  it("typed amounts per invoice; the rest stays on account", async () => {
    const c = await newCustomer();
    const a = await newInvoice(c, "1000.00", "2026-11-01");
    const b = await newInvoice(c, "2000.00", "2026-11-02");
    const res = await receive(c, "2500", "MANUAL", {
      [`alloc:${a}`]: "400",
      [`alloc:${b}`]: "1,500.50",
    });
    expect(res.success).toBe(true);
    expect(res.message).toMatch(/₹599\.50 kept on account/);
    expect((await invoice(a)).outstanding).toBe("600.00");
    expect((await invoice(b)).outstanding).toBe("499.50");
    expect(await allocated(res.receiptId!)).toBe("1900.50");
  });

  it("refuses more than an invoice's outstanding, or more than received, and writes nothing", async () => {
    const c = await newCustomer();
    const a = await newInvoice(c, "1000.00", "2026-11-01");
    const b = await newInvoice(c, "1000.00", "2026-11-02");
    const tooMuch = await receive(c, "5000", "MANUAL", { [`alloc:${a}`]: "1000.01" });
    expect(tooMuch.error).toMatch(/has only ₹1,000\.00 outstanding/);
    const overReceipt = await receive(c, "1500", "MANUAL", {
      [`alloc:${a}`]: "1000",
      [`alloc:${b}`]: "600",
    });
    expect(overReceipt.error).toMatch(/add up to ₹1,600\.00, more than the ₹1,500\.00/);
    const decimals = await receive(c, "10.005", "ON_ACCOUNT");
    expect(decimals.error).toMatch(/at most 2 decimals/);
    const zero = await receive(c, "0", "ON_ACCOUNT");
    expect(zero.error).toMatch(/greater than zero/);
    expect(await receiptCount(c)).toBe(0);
    expect((await invoice(a)).outstanding).toBe("1000.00");
  });

  it("refuses another customer's invoice and another company's customer", async () => {
    const c = await newCustomer();
    const someoneElse = await newCustomer();
    const theirs = await newInvoice(someoneElse, "500.00", "2026-11-01");
    const res = await receive(c, "100", "MANUAL", { [`alloc:${theirs}`]: "100" });
    expect(res.error).toMatch(/not an open invoice of this customer/);

    const foreign = await newCustomer(otherOrg);
    const foreignInv = await newInvoice(foreign, "500.00", "2026-11-01", otherOrg);
    expect((await receive(foreign, "100", "ON_ACCOUNT")).error).toMatch(/Customer not found/);
    const sneaky = await receive(c, "100", "MANUAL", { [`alloc:${foreignInv}`]: "100" });
    expect(sneaky.error).toMatch(/not an open invoice of this customer/);
    expect((await invoice(foreignInv)).outstanding).toBe("500.00");
    expect(await receiptCount(c)).toBe(0);
  });
});

describe("review follow-ups", () => {
  it("a stale cached balance doesn't make oldest first skip an invoice", async () => {
    const c = await newCustomer();
    const a = await newInvoice(c, "1000.00", "2026-11-01");
    // Cache wrongly says paid; the ledger has nothing against it.
    await owner.query(
      `UPDATE "Invoice" SET "outstandingAmount" = 0, status = 'PAID' WHERE id = $1`,
      [a]
    );
    const res = await receive(c, "400", "OLDEST_FIRST");
    expect(res.success).toBe(true);
    expect(await invoice(a)).toEqual({ paid: "400.00", outstanding: "600.00", status: "PARTIAL" });
  });

  it("Indian comma format is read exactly; a future date or blank typed amounts are refused", async () => {
    const c = await newCustomer();
    const a = await newInvoice(c, "150000.00", "2026-11-01");
    const ok = await receive(c, "1,50,000", "MANUAL", { [`alloc:${a}`]: "1,50,000.00" });
    expect(ok.success).toBe(true);
    expect((await invoice(a)).status).toBe("PAID");
    const future = await receive(c, "10", "ON_ACCOUNT", { receivedOn: "2099-01-01" });
    expect(future.error).toMatch(/can't be in the future/);
    await newInvoice(c, "100.00", "2026-11-05");
    const blank = await receive(c, "10", "MANUAL");
    expect(blank.error).toMatch(/at least one invoice/);
    const noOpen = await receive(await newCustomer(), "10", "OLDEST_FIRST");
    expect(noOpen.error).toMatch(/no unpaid invoices/);
    expect(await receiptCount(c)).toBe(1);
  });

  it("applying an advance writes allocation and invoice audit rows", async () => {
    const c = await newCustomer();
    const receiptId = (await receive(c, "500", "ON_ACCOUNT")).receiptId!;
    const a = await newInvoice(c, "300.00", "2026-11-01");
    const b = await newInvoice(c, "300.00", "2026-11-02");
    expect((await applyOnAccount({}, form({ receiptId, mode: "OLDEST_FIRST" }))).success).toBe(
      true
    );
    const { rows } = await owner.query(
      `SELECT entity, count(*)::int AS n FROM "AuditLog"
        WHERE "organizationId" = $1 AND ("entityId" IN ($2, $3) OR (entity = 'ReceiptAllocation' AND after->>'receiptId' = $4))
        GROUP BY entity ORDER BY entity`,
      [org, a, b, receiptId]
    );
    expect(Object.fromEntries(rows.map((r) => [r.entity, r.n]))).toEqual({
      Invoice: 2,
      ReceiptAllocation: 2,
    });
  });

  it("the single-invoice payment and a multi-invoice receipt at the same moment never overpay", async () => {
    const c = await newCustomer();
    const a = await newInvoice(c, "1000.00", "2026-11-01");
    const results = await Promise.all([
      addPayment(
        null,
        form({ invoiceId: a, amount: "800", method: "UPI", paymentDate: "2026-12-05" })
      ),
      receive(c, "800", "OLDEST_FIRST"),
    ]);
    expect(results.filter((r) => r && "success" in r && r.success)).toHaveLength(2);
    expect(await invoice(a)).toEqual({ paid: "1000.00", outstanding: "0.00", status: "PAID" });
    expect(await cacheMatchesLedger()).toBe(0);
  });
});

describe("money on account (advances)", () => {
  it("an advance is kept whole, then applied oldest first when invoices exist", async () => {
    const c = await newCustomer();
    const res = await receive(c, "3000", "ON_ACCOUNT");
    expect(res.success).toBe(true);
    expect(res.message).toMatch(/Nothing applied to invoices; ₹3,000\.00 kept on account/);
    const receiptId = res.receiptId!;
    expect(await allocated(receiptId)).toBe("0.00");

    // Nothing to apply yet
    const early = await applyOnAccount({}, form({ receiptId, mode: "OLDEST_FIRST" }));
    expect(early.error).toMatch(/no unpaid invoices/);

    const first = await newInvoice(c, "1200.00", "2026-12-01");
    const second = await newInvoice(c, "2500.00", "2026-12-20");
    const applied = await applyOnAccount({}, form({ receiptId, mode: "OLDEST_FIRST" }));
    expect(applied.success).toBe(true);
    expect((await invoice(first)).status).toBe("PAID");
    expect((await invoice(second)).outstanding).toBe("700.00");
    expect(await allocated(receiptId)).toBe("3000.00");

    const again = await applyOnAccount({}, form({ receiptId, mode: "OLDEST_FIRST" }));
    expect(again.error).toMatch(/nothing left on account/);
    expect(await cacheMatchesLedger()).toBe(0);
  });

  it("two people applying the same advance at the same moment can't use it twice", async () => {
    const c = await newCustomer();
    const receiptId = (await receive(c, "1000", "ON_ACCOUNT")).receiptId!;
    const a = await newInvoice(c, "1000.00", "2026-11-01");
    const b = await newInvoice(c, "1000.00", "2026-11-02");
    const results = await Promise.all([
      applyOnAccount({}, form({ receiptId, mode: "MANUAL", [`alloc:${a}`]: "1000" })),
      applyOnAccount({}, form({ receiptId, mode: "MANUAL", [`alloc:${b}`]: "1000" })),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(await allocated(receiptId)).toBe("1000.00");
    expect(await cacheMatchesLedger()).toBe(0);
  });

  it("two receipts for the same invoices at the same moment never overpay", async () => {
    const c = await newCustomer();
    const a = await newInvoice(c, "1000.00", "2026-11-01");
    const b = await newInvoice(c, "1000.00", "2026-11-02");
    await Promise.all([receive(c, "1500", "OLDEST_FIRST"), receive(c, "1500", "OLDEST_FIRST")]);
    expect((await invoice(a)).outstanding).toBe("0.00");
    expect((await invoice(b)).outstanding).toBe("0.00");
    const { rows } = await owner.query(
      `SELECT SUM(amount)::numeric(14,2)::text AS received FROM "Receipt" WHERE "customerId" = $1`,
      [c]
    );
    expect(rows[0].received).toBe("3000.00"); // 2,000 applied, 1,000 on account
    expect(await cacheMatchesLedger()).toBe(0);
  });
});

describe("who can record receipts", () => {
  it("Sales can; Collector and Viewer can't; a temporary-password session can't", async () => {
    const c = await newCustomer();
    signedInAs("SALES");
    expect((await receive(c, "10", "ON_ACCOUNT")).success).toBe(true);
    for (const role of ["COLLECTOR", "VIEWER"]) {
      signedInAs(role);
      expect((await receive(c, "10", "ON_ACCOUNT")).error).toMatch(/role doesn't allow/);
    }
    // reason: minimal NextAuth session double
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: actorId, role: "OWNER", organizationId: org, mustChangePassword: true },
    } as unknown as Session);
    expect((await receive(c, "10", "ON_ACCOUNT")).error).toMatch(/Choose your own password/);
    expect(await receiptCount(c)).toBe(1);
  });
});
