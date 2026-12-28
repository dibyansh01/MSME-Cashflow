/**
 * P1-T4b: tenant isolation proven against a real PostgreSQL database.
 *
 * Setup data is written as the table owner; every assertion runs as `cashflow_app`,
 * the same restricted role the app uses in production. Each test run uses fresh
 * random ids and removes its own rows afterwards.
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTenantClient, withTenantTransaction, TENANT_MODELS } from "@/lib/db/tenant";

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const APP_URL = process.env.INTEGRATION_APP_URL!;

type OrgFixture = {
  orgId: string;
  customerId: string;
  invoiceId: string;
  followUpId: string;
  paymentId: string;
  receiptId: string;
  allocationId: string;
  adjustmentId: string;
  creditNoteId: string;
  promiseId: string;
  importBatchId: string;
  importRowId: string;
  vendorId: string;
  categoryId: string;
  expenseId: string;
  vendorInvoiceId: string;
  vendorPaymentId: string;
  auditId: string;
};

function makeIds(label: string): OrgFixture {
  const id = () => `it-${label}-${randomUUID()}`;
  return {
    orgId: id(),
    customerId: id(),
    invoiceId: id(),
    followUpId: id(),
    paymentId: id(),
    receiptId: id(),
    allocationId: id(),
    adjustmentId: id(),
    creditNoteId: id(),
    promiseId: id(),
    importBatchId: id(),
    importRowId: id(),
    vendorId: id(),
    categoryId: id(),
    expenseId: id(),
    vendorInvoiceId: id(),
    vendorPaymentId: id(),
    auditId: id(),
  };
}

const A = makeIds("a");
const B = makeIds("b");

// Prisma delegate name for each tenant table.
const DELEGATES: Record<(typeof TENANT_MODELS)[number], string> = {
  Customer: "customer",
  Invoice: "invoice",
  FollowUp: "followUp",
  PaymentEntry: "paymentEntry",
  Receipt: "receipt",
  ReceiptAllocation: "receiptAllocation",
  Adjustment: "adjustment",
  CreditNote: "creditNote",
  PaymentPromise: "paymentPromise",
  ImportBatch: "importBatch",
  ImportRow: "importRow",
  ImportMapping: "importMapping",
  BankBalanceSnapshot: "bankBalanceSnapshot",
  Commitment: "commitment",
  Vendor: "vendor",
  ExpenseCategory: "expenseCategory",
  Expense: "expense",
  VendorInvoice: "vendorInvoice",
  VendorPayment: "vendorPayment",
  AuditLog: "auditLog",
};

async function seedOrg(db: Client, f: OrgFixture, name: string) {
  await db.query(`INSERT INTO "Organization" (id, name) VALUES ($1, $2)`, [f.orgId, name]);
  await db.query(`INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, $3)`, [
    f.customerId,
    f.orgId,
    `${name} customer`,
  ]);
  await db.query(
    `INSERT INTO "Invoice" (id, "organizationId", "customerId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, 'INV-1', now(), now(), 1000.00, 1000.00, 'UNPAID')`,
    [f.invoiceId, f.orgId, f.customerId]
  );
  await db.query(
    `INSERT INTO "FollowUp" (id, "organizationId", "invoiceId", method, status)
     VALUES ($1, $2, $3, 'CALL', 'NO_RESPONSE')`,
    [f.followUpId, f.orgId, f.invoiceId]
  );
  await db.query(
    `INSERT INTO "PaymentEntry" (id, "organizationId", "invoiceId", amount, method)
     VALUES ($1, $2, $3, 100.00, 'UPI')`,
    [f.paymentId, f.orgId, f.invoiceId]
  );
  await db.query(
    `INSERT INTO "Receipt" (id, "organizationId", "customerId", amount, "receivedOn", method)
     VALUES ($1, $2, $3, 100.00, now(), 'UPI')`,
    [f.receiptId, f.orgId, f.customerId]
  );
  await db.query(
    `INSERT INTO "ReceiptAllocation" (id, "organizationId", "receiptId", "invoiceId", amount)
     VALUES ($1, $2, $3, $4, 100.00)`,
    [f.allocationId, f.orgId, f.receiptId, f.invoiceId]
  );
  await db.query(
    `INSERT INTO "Adjustment" (id, "organizationId", "invoiceId", type, amount, "adjustedOn")
     VALUES ($1, $2, $3, 'DISCOUNT', 10.00, now())`,
    [f.adjustmentId, f.orgId, f.invoiceId]
  );
  await db.query(
    `INSERT INTO "CreditNote" (id, "organizationId", "customerId", "invoiceId", "creditNoteNo", "issuedOn", amount)
     VALUES ($1, $2, $3, $4, 'CN-1', now(), 20.00)`,
    [f.creditNoteId, f.orgId, f.customerId, f.invoiceId]
  );
  await db.query(
    `INSERT INTO "PaymentPromise" (id, "organizationId", "customerId", "invoiceId", amount, "madeOn", "promisedFor", "createdById")
     VALUES ($1, $2, $3, $4, 100.00, '2026-12-01', '2026-12-10', 'it-user')`,
    [f.promiseId, f.orgId, f.customerId, f.invoiceId]
  );
  await db.query(
    `INSERT INTO "ImportBatch" (id, "organizationId", kind, "fileName", "fileSha256", "asOf", "rowCount", "readyCount", "readyTotal", "createdById")
     VALUES ($1, $2, 'CUSTOMER_OUTSTANDING', 'r.csv', 'x', '2026-12-01', 1, 1, 100.00, 'it-user')`,
    [f.importBatchId, f.orgId]
  );
  await db.query(
    `INSERT INTO "ImportRow" (id, "organizationId", "batchId", "rowNumber", status) VALUES ($1, $2, $3, 1, 'READY')`,
    [f.importRowId, f.orgId, f.importBatchId]
  );
  await db.query(
    `INSERT INTO "ImportMapping" (id, "organizationId", kind, signature, columns, "createdById", "updatedAt")
     VALUES ($1, $2, 'CUSTOMER_OUTSTANDING', $3, '{"party": 0, "amount": 1}', 'it-user', now())`,
    [`${f.importRowId}-map`, f.orgId, `party|amount|${f.orgId}`]
  );
  await db.query(
    `INSERT INTO "BankBalanceSnapshot" (id, "organizationId", "accountLabel", "asOf", balance, "createdById")
     VALUES ($1, $2, 'Main', '2026-12-01', 1000.00, 'it-user')`,
    [`${f.importRowId}-bank`, f.orgId]
  );
  await db.query(
    `INSERT INTO "Commitment" (id, "organizationId", label, kind, amount, frequency, "firstDueOn", "createdById", "updatedAt")
     VALUES ($1, $2, 'Rent', 'RENT', 50000.00, 'MONTHLY', '2026-12-05', 'it-user', now())`,
    [`${f.importRowId}-commit`, f.orgId]
  );
  await db.query(`INSERT INTO "Vendor" (id, "organizationId", name) VALUES ($1, $2, $3)`, [
    f.vendorId,
    f.orgId,
    `${name} vendor`,
  ]);
  await db.query(
    `INSERT INTO "ExpenseCategory" (id, "organizationId", name) VALUES ($1, $2, 'Rent')`,
    [f.categoryId, f.orgId]
  );
  await db.query(
    `INSERT INTO "Expense" (id, "organizationId", "categoryId", "expenseDate", amount, "paymentMode")
     VALUES ($1, $2, $3, now(), 500.00, 'BANK')`,
    [f.expenseId, f.orgId, f.categoryId]
  );
  await db.query(
    `INSERT INTO "VendorInvoice" (id, "organizationId", "vendorId", "invoiceNo", "invoiceDate", "dueDate",
       "invoiceAmount", "outstandingAmount", status)
     VALUES ($1, $2, $3, 'VINV-1', now(), now(), 2000.00, 2000.00, 'UNPAID')`,
    [f.vendorInvoiceId, f.orgId, f.vendorId]
  );
  await db.query(
    `INSERT INTO "VendorPayment" (id, "organizationId", "vendorInvoiceId", amount, method)
     VALUES ($1, $2, $3, 200.00, 'BANK')`,
    [f.vendorPaymentId, f.orgId, f.vendorInvoiceId]
  );
  await db.query(
    `INSERT INTO "AuditLog" (id, "organizationId", "actorId", entity, "entityId", action, after)
     VALUES ($1, $2, 'it-user', 'Invoice', $3, 'CREATE', '{}')`,
    [f.auditId, f.orgId, f.invoiceId]
  );
}

async function removeOrg(db: Client, orgId: string) {
  // Children first: some relations use ON DELETE RESTRICT.
  for (const table of [
    "AuditLog",
    "VendorPayment",
    "VendorInvoice",
    "Expense",
    "ExpenseCategory",
    "Vendor",
    "ReceiptAllocation",
    "Receipt",
    "Adjustment",
    "CreditNote",
    "PaymentPromise",
    "ImportRow",
    "ImportBatch",
    "ImportMapping",
    "BankBalanceSnapshot",
    "Commitment",
    "PaymentEntry",
    "FollowUp",
    "Invoice",
    "Customer",
  ]) {
    await db.query(`DELETE FROM "${table}" WHERE "organizationId" = $1`, [orgId]);
  }
  await db.query(`DELETE FROM "Organization" WHERE id = $1`, [orgId]);
}

/** Runs `fn` as cashflow_app inside a transaction (optionally with a tenant set), then rolls back. */
async function asApp<T>(orgId: string | null, fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: APP_URL });
  await db.connect();
  try {
    await db.query("BEGIN");
    if (orgId) {
      await db.query(`SELECT set_config('app.current_org', $1, true)`, [orgId]);
    }
    return await fn(db);
  } finally {
    await db.query("ROLLBACK").catch(() => undefined);
    await db.end();
  }
}

let owner: Client;

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await seedOrg(owner, A, "Org A");
  await seedOrg(owner, B, "Org B");
});

afterAll(async () => {
  if (!owner) return;
  await removeOrg(owner, A.orgId);
  await removeOrg(owner, B.orgId);
  await owner.end();
});

describe("Database guard: RLS configuration", () => {
  it("has RLS enabled and a policy on every tenant table", async () => {
    const { rows } = await owner.query(
      `SELECT c.relname AS table, c.relrowsecurity AS rls,
              (SELECT count(*)::int FROM pg_policies p
                 WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = ANY($1)`,
      [[...TENANT_MODELS]]
    );
    expect(rows).toHaveLength(TENANT_MODELS.length);
    for (const row of rows) {
      expect({ table: row.table, rls: row.rls }).toEqual({ table: row.table, rls: true });
      expect({ table: row.table, policies: row.policies }).toEqual({
        table: row.table,
        policies: 1,
      });
    }
  });

  it("has no policy that allows rows when the tenant is unset", async () => {
    const { rows } = await owner.query(
      `SELECT tablename, qual, with_check FROM pg_policies
        WHERE schemaname = 'public' AND tablename = ANY($1)`,
      [[...TENANT_MODELS]]
    );
    for (const row of rows) {
      expect(row.qual).not.toMatch(/IS NULL/i);
      expect(row.with_check).not.toMatch(/IS NULL/i);
    }
  });

  it("runs the app as a role that cannot bypass RLS and owns no tables", async () => {
    const { rows } = await owner.query(
      `SELECT rolsuper, rolbypassrls,
              (SELECT count(*)::int FROM pg_tables
                 WHERE schemaname = 'public' AND tableowner = 'cashflow_app') AS owned
         FROM pg_roles WHERE rolname = 'cashflow_app'`
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false, owned: 0 }]);

    const who = await asApp(null, (db) => db.query(`SELECT current_user AS u`));
    expect(who.rows[0].u).toBe("cashflow_app");
  });
});

describe("Raw SQL as cashflow_app (database layer alone)", () => {
  it.each([...TENANT_MODELS])("%s: returns zero rows when no tenant is set", async (table) => {
    const { rows } = await asApp(null, (db) =>
      db.query(`SELECT count(*)::int AS n FROM "${table}"`)
    );
    expect(rows[0].n).toBe(0);
  });

  it.each([...TENANT_MODELS])("%s: returns only Org A rows when tenant is Org A", async (table) => {
    const { rows } = await asApp(A.orgId, (db) =>
      db.query(
        `SELECT DISTINCT "organizationId" AS org FROM "${table}" WHERE "organizationId" = ANY($1)`,
        [[A.orgId, B.orgId]]
      )
    );
    expect(rows).toEqual([{ org: A.orgId }]);
  });

  it("rejects inserting a row for Org B while the tenant is Org A", async () => {
    await expect(
      asApp(A.orgId, (db) =>
        db.query(`INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'x')`, [
          `it-x-${randomUUID()}`,
          B.orgId,
        ])
      )
    ).rejects.toThrow(/row-level security/i);
  });

  it("cannot update or delete Org B rows while the tenant is Org A", async () => {
    const result = await asApp(A.orgId, async (db) => {
      const upd = await db.query(`UPDATE "Customer" SET name = 'hacked' WHERE id = $1`, [
        B.customerId,
      ]);
      const del = await db.query(`DELETE FROM "PaymentEntry" WHERE id = $1`, [B.paymentId]);
      return { updated: upd.rowCount, deleted: del.rowCount };
    });
    expect(result).toEqual({ updated: 0, deleted: 0 });

    const check = await owner.query(`SELECT name FROM "Customer" WHERE id = $1`, [B.customerId]);
    expect(check.rows[0].name).toBe("Org B customer");
  });

  it("cannot move an Org A row into Org B", async () => {
    await expect(
      asApp(A.orgId, (db) =>
        db.query(`UPDATE "Customer" SET "organizationId" = $1 WHERE id = $2`, [
          B.orgId,
          A.customerId,
        ])
      )
    ).rejects.toThrow(/row-level security/i);
  });
});

describe("Tenant client as cashflow_app (both layers, as the app runs)", () => {
  it.each([...TENANT_MODELS])("%s: findMany returns only Org A rows", async (model) => {
    const db = getTenantClient(A.orgId);
    // reason: delegate chosen dynamically per model
    const rows = await (db as any)[DELEGATES[model]].findMany({
      where: { organizationId: A.orgId },
      select: { organizationId: true },
    });
    expect(rows.length).toBe(1);
    expect(rows.every((r: { organizationId: string }) => r.organizationId === A.orgId)).toBe(true);
  });

  it("findUnique of an Org B id returns null", async () => {
    const db = getTenantClient(A.orgId);
    expect(await db.customer.findUnique({ where: { id: B.customerId } })).toBeNull();
    expect(await db.invoice.findUnique({ where: { id: B.invoiceId } })).toBeNull();
  });

  it("update of an Org B id fails and leaves the row unchanged", async () => {
    const db = getTenantClient(A.orgId);
    await expect(
      db.customer.update({ where: { id: B.customerId }, data: { name: "hacked" } })
    ).rejects.toThrow();
    const check = await owner.query(`SELECT name FROM "Customer" WHERE id = $1`, [B.customerId]);
    expect(check.rows[0].name).toBe("Org B customer");
  });

  it("upsert aimed at an Org B id never changes the Org B row", async () => {
    const db = getTenantClient(A.orgId);
    await db.customer
      .upsert({
        where: { id: B.customerId },
        update: { name: "hacked" },
        create: { id: B.customerId, name: "hacked" },
      })
      .catch(() => undefined);
    const check = await owner.query(`SELECT name, "organizationId" FROM "Customer" WHERE id = $1`, [
      B.customerId,
    ]);
    expect(check.rows[0]).toEqual({ name: "Org B customer", organizationId: B.orgId });
  });

  it("aggregates only Org A amounts", async () => {
    const db = getTenantClient(A.orgId);
    const sum = await db.paymentEntry.aggregate({
      where: { invoiceId: { in: [A.invoiceId, B.invoiceId] } },
      _sum: { amount: true },
    });
    expect(sum._sum.amount?.toFixed(2)).toBe("100.00");
  });

  it("withTenantTransaction: raw SQL inside the transaction sees only Org A", async () => {
    const orgs = await withTenantTransaction(A.orgId, async (tx) => {
      const rows: { org: string }[] = await tx.$queryRaw`
        SELECT DISTINCT "organizationId" AS org FROM "Customer"`;
      return rows.map((r) => r.org);
    });
    expect(orgs).toEqual([A.orgId]);
  });

  it("passes an org id containing a quote safely as a bind value", async () => {
    const tricky = "org' OR '1'='1";
    const db = getTenantClient(tricky);
    expect(await db.customer.findMany()).toEqual([]);
    const viaTx = await withTenantTransaction(tricky, async (tx) => {
      const rows: { n: number }[] = await tx.$queryRaw`SELECT count(*)::int AS n FROM "Customer"`;
      return rows[0].n;
    });
    expect(viaTx).toBe(0);
  });
});

describe("withTenantTransaction writes (regression: P1-T3 transactions threw `$extends is not a function`)", () => {
  it("creates a receipt and updates its invoice atomically for Org A", async () => {
    const paymentId = `it-pay-${randomUUID()}`;
    await withTenantTransaction(A.orgId, async (tx) => {
      await tx.receipt.create({
        data: {
          id: paymentId,
          customerId: A.customerId,
          amount: "50.00",
          method: "CASH",
          receivedOn: new Date(),
        },
      });
      await tx.invoice.update({ where: { id: A.invoiceId }, data: { paidAmount: "150.00" } });
    });
    const { rows } = await owner.query(
      `SELECT r."organizationId" AS org, i."paidAmount"::text AS paid
         FROM "Receipt" r JOIN "Invoice" i ON i.id = $2 WHERE r.id = $1`,
      [paymentId, A.invoiceId]
    );
    expect(rows).toEqual([{ org: A.orgId, paid: "150.00" }]);
  });

  it("rolls back everything when a write in the transaction targets Org B", async () => {
    const paymentId = `it-pay-${randomUUID()}`;
    await expect(
      withTenantTransaction(A.orgId, async (tx) => {
        await tx.receipt.create({
          data: {
            id: paymentId,
            customerId: A.customerId,
            amount: "10.00",
            method: "CASH",
            receivedOn: new Date(),
          },
        });
        await tx.invoice.update({ where: { id: B.invoiceId }, data: { paidAmount: "999.00" } });
      })
    ).rejects.toThrow();
    const { rows } = await owner.query(`SELECT count(*)::int AS n FROM "Receipt" WHERE id = $1`, [
      paymentId,
    ]);
    expect(rows[0].n).toBe(0);
  });
});
