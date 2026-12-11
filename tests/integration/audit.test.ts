/**
 * P1-T6: audit log, append-only rules, payment row locking and RESTRICT deletes,
 * exercised through the real server actions against PostgreSQL as `cashflow_app`.
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth";
import { createInvoice } from "@/app/invoices/actions";
import { addPayment } from "@/app/invoices/[id]/payment/actions";
import { addVendorPayment } from "@/app/vendor-invoices/[id]/payment/actions";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const APP_URL = process.env.INTEGRATION_APP_URL!;

const orgA = `it-audit-a-${randomUUID()}`;
const orgB = `it-audit-b-${randomUUID()}`;
const actorId = `it-actor-${randomUUID()}`;
const customerA = `it-cust-${randomUUID()}`;
const vendorA = `it-vend-${randomUUID()}`;

let owner: Client;

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function newInvoice(total: string): Promise<string> {
  const id = `it-inv-${randomUUID()}`;
  await owner.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, $4, now(), now(), $5, $5, 'UNPAID')`,
    [id, orgA, customerA, `INV-${id.slice(-6)}`, total]
  );
  return id;
}

async function auditRows(entityId: string) {
  const { rows } = await owner.query(
    `SELECT "organizationId", "actorId", entity, action, before, after
       FROM "AuditLog" WHERE "entityId" = $1 ORDER BY at, action`,
    [entityId]
  );
  return rows;
}

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(
    `INSERT INTO "Organization" (id, name) VALUES ($1, 'Audit A'), ($2, 'Audit B')`,
    [orgA, orgB]
  );
  await owner.query(
    `INSERT INTO "Customer" (id, "organizationId", name, "creditTerms") VALUES ($1, $2, 'Audit customer', 30)`,
    [customerA, orgA]
  );
  await owner.query(
    `INSERT INTO "Vendor" (id, "organizationId", name) VALUES ($1, $2, 'Audit vendor')`,
    [vendorA, orgA]
  );
});

afterAll(async () => {
  if (!owner) return;
  for (const t of [
    "AuditLog",
    "VendorPayment",
    "VendorInvoice",
    "Vendor",
    "ReceiptAllocation",
    "Receipt",
    "PaymentEntry",
    "Invoice",
    "Customer",
  ]) {
    await owner.query(`DELETE FROM "${t}" WHERE "organizationId" = ANY($1)`, [[orgA, orgB]]);
  }
  await owner.query(`DELETE FROM "Organization" WHERE id = ANY($1)`, [[orgA, orgB]]);
  await owner.end();
});

beforeEach(() => {
  // reason: minimal NextAuth session double
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: actorId, role: "OWNER", organizationId: orgA, email: "o@example.com" },
  } as any);
});

describe("createInvoice writes an audit row in the same transaction", () => {
  it("records CREATE with the full new row, money as exact strings", async () => {
    const invoiceNo = `AUD-${randomUUID().slice(0, 8)}`;
    const res = await createInvoice(
      {},
      form({
        customerId: customerA,
        invoiceNo,
        invoiceDate: "2026-12-01",
        invoiceAmount: "1000.00",
        paidAmount: "0",
        gstRate: "18",
        isGstInclusive: "false",
      })
    );
    expect(res).toEqual({ success: true });
    const { rows } = await owner.query(`SELECT id FROM "Invoice" WHERE "invoiceNo" = $1`, [
      invoiceNo,
    ]);
    const audit = await auditRows(rows[0].id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      organizationId: orgA,
      actorId,
      entity: "Invoice",
      action: "CREATE",
      before: null,
    });
    // 1000.00 + 18% = 180.00 GST
    expect(audit[0].after).toMatchObject({
      invoiceNo,
      invoiceAmount: "1000",
      gstAmount: "180",
      status: "UNPAID",
    });
  });
});

describe("addPayment", () => {
  it("records the payment (CREATE) and the invoice change (UPDATE with before/after)", async () => {
    const invoiceId = await newInvoice("1180.00");
    const res = await addPayment(
      null,
      form({ invoiceId, amount: "500.50", method: "UPI", paymentDate: "2026-12-05" })
    );
    expect(res).toMatchObject({ success: true });

    const invoiceAudit = await auditRows(invoiceId);
    expect(invoiceAudit).toHaveLength(1);
    expect(invoiceAudit[0]).toMatchObject({ entity: "Invoice", action: "UPDATE", actorId });
    expect(invoiceAudit[0].before).toMatchObject({
      paidAmount: "0",
      outstandingAmount: "1180",
      status: "UNPAID",
    });
    // 1180.00 − 500.50 = 679.50
    expect(invoiceAudit[0].after).toMatchObject({
      paidAmount: "500.5",
      outstandingAmount: "679.5",
      status: "PARTIAL",
    });
    expect(invoiceAudit[0].before).not.toHaveProperty("payments");

    const { rows } = await owner.query(
      `SELECT a.id AS "allocationId", a."receiptId" FROM "ReceiptAllocation" a WHERE a."invoiceId" = $1`,
      [invoiceId]
    );
    expect(rows).toHaveLength(1);
    const receiptAudit = await auditRows(rows[0].receiptId);
    expect(receiptAudit).toEqual([
      expect.objectContaining({ entity: "Receipt", action: "CREATE", before: null }),
    ]);
    expect(receiptAudit[0].after).toMatchObject({
      customerId: customerA,
      amount: "500.5",
      method: "UPI",
      isOpening: false,
    });
    const allocationAudit = await auditRows(rows[0].allocationId);
    expect(allocationAudit[0]).toMatchObject({ entity: "ReceiptAllocation", action: "CREATE" });
    expect(allocationAudit[0].after).toMatchObject({ invoiceId, amount: "500.5" });
  });

  it("refuses an overpayment and writes nothing", async () => {
    const invoiceId = await newInvoice("100.00");
    const res = await addPayment(
      null,
      form({ invoiceId, amount: "100.01", method: "CASH", paymentDate: "2026-12-05" })
    );
    expect(res).toEqual({ error: expect.stringContaining("exceeds outstanding") });
    const { rows } = await owner.query(
      `SELECT (SELECT count(*)::int FROM "ReceiptAllocation" WHERE "invoiceId" = $1)
            + (SELECT count(*)::int FROM "Receipt" WHERE "customerId" = $2 AND amount = 100.01) AS n`,
      [invoiceId, customerA]
    );
    expect(rows[0].n).toBe(0);
    expect(await auditRows(invoiceId)).toHaveLength(0);
  });

  it("two simultaneous payments cannot overpay (row lock): one succeeds, one is refused", async () => {
    // total 1000.00; each payment 600.00; both together (1200.00) would overpay
    const invoiceId = await newInvoice("1000.00");
    const pay = () =>
      addPayment(
        null,
        form({ invoiceId, amount: "600.00", method: "BANK", paymentDate: "2026-12-05" })
      );
    const results = await Promise.all([pay(), pay()]);
    const ok = results.filter((r) => "success" in r && r.success);
    const refused = results.filter((r) => "error" in r && r.error);
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(1);

    const { rows } = await owner.query(
      `SELECT "paidAmount"::text AS paid, (SELECT count(*)::int FROM "ReceiptAllocation" WHERE "invoiceId" = $1) AS n
         FROM "Invoice" WHERE id = $1`,
      [invoiceId]
    );
    expect(rows[0]).toEqual({ paid: "600.00", n: 1 });
  });

  it("is refused for a role without receipt:record, with nothing written", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: actorId, role: "VIEWER", organizationId: orgA },
    } as any);
    const invoiceId = await newInvoice("50.00");
    const res = await addPayment(
      null,
      form({ invoiceId, amount: "10.00", method: "CASH", paymentDate: "2026-12-05" })
    );
    expect(res).toEqual({ error: expect.stringContaining("doesn't allow") });
    expect(await auditRows(invoiceId)).toHaveLength(0);
  });
});

describe("addVendorPayment", () => {
  it("records the vendor payment and the bill change", async () => {
    const billId = `it-vinv-${randomUUID()}`;
    await owner.query(
      `INSERT INTO "VendorInvoice" (id, "organizationId", "vendorId", "invoiceNo", "invoiceDate", "dueDate",
         "invoiceAmount", "outstandingAmount", status)
       VALUES ($1, $2, $3, 'V-1', now(), now(), 2000.00, 2000.00, 'UNPAID')`,
      [billId, orgA, vendorA]
    );
    const res = await addVendorPayment(
      null,
      form({
        invoiceId: billId,
        amount: "2000.00",
        method: "BANK",
        paymentDate: "2026-12-05",
      })
    );
    expect(res).toMatchObject({ success: true });
    const audit = await auditRows(billId);
    expect(audit).toHaveLength(1);
    expect(audit[0].after).toMatchObject({ status: "PAID", outstandingAmount: "0" });
  });
});

describe("database rules", () => {
  async function asApp<T>(orgId: string, fn: (db: Client) => Promise<T>): Promise<T> {
    const db = new Client({ connectionString: APP_URL });
    await db.connect();
    try {
      await db.query("BEGIN");
      await db.query(`SELECT set_config('app.current_org', $1, true)`, [orgId]);
      return await fn(db);
    } finally {
      await db.query("ROLLBACK").catch(() => undefined);
      await db.end();
    }
  }

  it("the app role cannot change or delete audit rows", async () => {
    await expect(
      asApp(orgA, (db) => db.query(`UPDATE "AuditLog" SET "actorId" = 'x'`))
    ).rejects.toThrow(/permission denied/);
    await expect(asApp(orgA, (db) => db.query(`DELETE FROM "AuditLog"`))).rejects.toThrow(
      /permission denied/
    );
    await expect(asApp(orgA, (db) => db.query(`TRUNCATE "AuditLog"`))).rejects.toThrow(
      /permission denied/
    );
  });

  it("another organization cannot read Org A's audit rows", async () => {
    const { rows } = await asApp(orgB, (db) =>
      db.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1`, [orgA])
    );
    expect(rows[0].n).toBe(0);
  });

  it("an invoice with payments cannot be deleted (RESTRICT), even by the owner", async () => {
    const invoiceId = await newInvoice("10.00");
    await owner.query(
      `INSERT INTO "PaymentEntry" (id, "organizationId", "invoiceId", amount, method) VALUES ($1, $2, $3, 5.00, 'CASH')`,
      [`it-pay-${randomUUID()}`, orgA, invoiceId]
    );
    await expect(owner.query(`DELETE FROM "Invoice" WHERE id = $1`, [invoiceId])).rejects.toThrow(
      /violates foreign key constraint/
    );
  });
});
