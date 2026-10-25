import { describe, it, expect, vi } from "vitest";
import { createTenantClient } from "@/lib/db/tenant";
import { Prisma } from "@prisma/client";
import { d, zero, add } from "@/lib/money";

interface InMemRecord {
  id: string;
  organizationId: string;
  [key: string]: any;
}

class InMemTable<T extends InMemRecord> {
  public records: T[] = [];

  constructor(initial: T[] = []) {
    this.records = [...initial];
  }

  findMany(args?: { where?: any; include?: any; orderBy?: any; take?: number; skip?: number }) {
    let result = [...this.records];
    if (args?.where) {
      result = result.filter((item) => {
        for (const [key, val] of Object.entries(args.where)) {
          if (val === undefined) continue;
          if (key === "organizationId" && item.organizationId !== val) return false;
          if (key === "id" && item.id !== val) return false;
          if (key === "status" && item.status !== val) return false;
        }
        return true;
      });
    }
    return result;
  }

  findUnique(args: { where: any; include?: any }) {
    return (
      this.records.find((item) => {
        if (args.where.id && item.id !== args.where.id) return false;
        if (args.where.organizationId && item.organizationId !== args.where.organizationId)
          return false;
        return true;
      }) ?? null
    );
  }

  create(args: { data: any }) {
    const record = { id: args.data.id || `id-${Date.now()}-${Math.random()}`, ...args.data } as T;
    this.records.push(record);
    return record;
  }

  update(args: { where: any; data: any }) {
    const index = this.records.findIndex((item) => {
      if (args.where.id && item.id !== args.where.id) return false;
      if (args.where.organizationId && item.organizationId !== args.where.organizationId)
        return false;
      return true;
    });
    if (index === -1) {
      throw new Error("Record to update not found");
    }
    this.records[index] = { ...this.records[index], ...args.data };
    return this.records[index];
  }

  delete(args: { where: any }) {
    const index = this.records.findIndex((item) => {
      if (args.where.id && item.id !== args.where.id) return false;
      if (args.where.organizationId && item.organizationId !== args.where.organizationId)
        return false;
      return true;
    });
    if (index === -1) {
      throw new Error("Record to delete not found");
    }
    const deleted = this.records[index];
    this.records.splice(index, 1);
    return deleted;
  }

  count(args?: { where?: any }) {
    return this.findMany(args).length;
  }

  aggregate(args?: { where?: any; _sum?: Record<string, boolean> }) {
    const matches = this.findMany(args);
    const sumResult: Record<string, any> = {};
    if (args?._sum) {
      for (const field of Object.keys(args._sum)) {
        let total = zero();
        for (const item of matches) {
          if (item[field] !== undefined && item[field] !== null) {
            total = add(total, item[field]);
          }
        }
        sumResult[field] = total;
      }
    }
    return { _sum: sumResult };
  }
}

function createMockPrismaWithStore(store: {
  customers: InMemTable<any>;
  invoices: InMemTable<any>;
  paymentEntries: InMemTable<any>;
  vendors: InMemTable<any>;
  vendorInvoices: InMemTable<any>;
  expenses: InMemTable<any>;
  followUps: InMemTable<any>;
}) {
  return {
    $extends: (extension: any) => {
      const getQueryFn = (model: string, op: string) => {
        return (
          extension.query?.[model.toLowerCase()]?.[op] ||
          extension.query?.$allModels?.[op] ||
          (async ({ args, query }: any) => query(args))
        );
      };

      const createModelDelegate = (modelName: string, table: InMemTable<any>) => ({
        findMany: async (args?: any) => {
          const fn = getQueryFn(modelName, "findMany");
          return fn({
            model: modelName,
            operation: "findMany",
            args: args ?? {},
            query: async (finalArgs: any) => table.findMany(finalArgs),
          });
        },
        findUnique: async (args: any) => {
          const fn = getQueryFn(modelName, "findUnique");
          return fn({
            model: modelName,
            operation: "findUnique",
            args,
            query: async (finalArgs: any) => table.findUnique(finalArgs),
          });
        },
        create: async (args: any) => {
          const fn = getQueryFn(modelName, "create");
          return fn({
            model: modelName,
            operation: "create",
            args,
            query: async (finalArgs: any) => table.create(finalArgs),
          });
        },
        update: async (args: any) => {
          const fn = getQueryFn(modelName, "update");
          return fn({
            model: modelName,
            operation: "update",
            args,
            query: async (finalArgs: any) => table.update(finalArgs),
          });
        },
        delete: async (args: any) => {
          const fn = getQueryFn(modelName, "delete");
          return fn({
            model: modelName,
            operation: "delete",
            args,
            query: async (finalArgs: any) => table.delete(finalArgs),
          });
        },
        count: async (args?: any) => {
          const fn = getQueryFn(modelName, "count");
          return fn({
            model: modelName,
            operation: "count",
            args: args ?? {},
            query: async (finalArgs: any) => table.count(finalArgs),
          });
        },
        aggregate: async (args?: any) => {
          const fn = getQueryFn(modelName, "aggregate");
          return fn({
            model: modelName,
            operation: "aggregate",
            args: args ?? {},
            query: async (finalArgs: any) => table.aggregate(finalArgs),
          });
        },
      });

      return {
        customer: createModelDelegate("Customer", store.customers),
        invoice: createModelDelegate("Invoice", store.invoices),
        paymentEntry: createModelDelegate("PaymentEntry", store.paymentEntries),
        vendor: createModelDelegate("Vendor", store.vendors),
        vendorInvoice: createModelDelegate("VendorInvoice", store.vendorInvoices),
        expense: createModelDelegate("Expense", store.expenses),
        followUp: createModelDelegate("FollowUp", store.followUps),
      };
    },
  };
}

describe("Cross-Tenant Isolation Suite (P1-T4)", () => {
  it("isolates Customer queries and mutations between Org A and Org B", async () => {
    const store = {
      customers: new InMemTable([
        { id: "cust-a1", organizationId: "org-A", name: "Alpha Customer 1" },
        { id: "cust-a2", organizationId: "org-A", name: "Alpha Customer 2" },
        { id: "cust-b1", organizationId: "org-B", name: "Beta Customer 1" },
      ]),
      invoices: new InMemTable([]),
      paymentEntries: new InMemTable([]),
      vendors: new InMemTable([]),
      vendorInvoices: new InMemTable([]),
      expenses: new InMemTable([]),
      followUps: new InMemTable([]),
    };

    const mockPrisma = createMockPrismaWithStore(store);
    const dbA = createTenantClient("org-A", mockPrisma as any);
    const dbB = createTenantClient("org-B", mockPrisma as any);

    // List isolation
    const customersA = await dbA.customer.findMany();
    expect(customersA.map((c: any) => c.id)).toEqual(["cust-a1", "cust-a2"]);
    expect(customersA.some((c: any) => c.organizationId === "org-B")).toBe(false);

    const customersB = await dbB.customer.findMany();
    expect(customersB.map((c: any) => c.id)).toEqual(["cust-b1"]);

    // Detail isolation
    const detailForA = await dbA.customer.findUnique({ where: { id: "cust-b1" } });
    expect(detailForA).toBeNull();

    // Cross-mutation prevention: Org A cannot update Org B customer
    await expect(
      dbA.customer.update({
        where: { id: "cust-b1" },
        data: { name: "Hacked by Org A" },
      })
    ).rejects.toThrow();

    // Verify Org B customer remains untouched
    const untouchedB = store.customers.records.find((c) => c.id === "cust-b1");
    expect(untouchedB?.name).toBe("Beta Customer 1");

    // Create automatically assigns Org A
    const newCust = await dbA.customer.create({ data: { name: "Alpha Customer 3" } });
    expect(newCust.organizationId).toBe("org-A");
  });

  it("isolates Invoice records and prevents cross-tenant mutations", async () => {
    const store = {
      customers: new InMemTable([]),
      invoices: new InMemTable([
        {
          id: "inv-a1",
          organizationId: "org-A",
          invoiceNo: "INV-A-001",
          invoiceAmount: new Prisma.Decimal("10000.00"),
          outstandingAmount: new Prisma.Decimal("10000.00"),
          status: "UNPAID",
        },
        {
          id: "inv-b1",
          organizationId: "org-B",
          invoiceNo: "INV-B-001",
          invoiceAmount: new Prisma.Decimal("50000.00"),
          outstandingAmount: new Prisma.Decimal("50000.00"),
          status: "UNPAID",
        },
      ]),
      paymentEntries: new InMemTable([]),
      vendors: new InMemTable([]),
      vendorInvoices: new InMemTable([]),
      expenses: new InMemTable([]),
      followUps: new InMemTable([]),
    };

    const mockPrisma = createMockPrismaWithStore(store);
    const dbA = createTenantClient("org-A", mockPrisma as any);
    const dbB = createTenantClient("org-B", mockPrisma as any);

    // List isolation
    const invsA = await dbA.invoice.findMany();
    expect(invsA.map((i: any) => i.id)).toEqual(["inv-a1"]);

    const invsB = await dbB.invoice.findMany();
    expect(invsB.map((i: any) => i.id)).toEqual(["inv-b1"]);

    // Org A cannot find or mutate Org B invoice
    const invDetail = await dbA.invoice.findUnique({ where: { id: "inv-b1" } });
    expect(invDetail).toBeNull();

    await expect(
      dbA.invoice.update({
        where: { id: "inv-b1" },
        data: { status: "PAID" },
      })
    ).rejects.toThrow();

    expect(store.invoices.records.find((i) => i.id === "inv-b1")?.status).toBe("UNPAID");
  });

  it("isolates PaymentEntry and Vendor records across tenants", async () => {
    const store = {
      customers: new InMemTable([]),
      invoices: new InMemTable([]),
      paymentEntries: new InMemTable([
        { id: "pay-a1", organizationId: "org-A", amount: new Prisma.Decimal("500.00") },
        { id: "pay-b1", organizationId: "org-B", amount: new Prisma.Decimal("1500.00") },
      ]),
      vendors: new InMemTable([
        { id: "vend-a1", organizationId: "org-A", name: "Vendor Alpha" },
        { id: "vend-b1", organizationId: "org-B", name: "Vendor Beta" },
      ]),
      vendorInvoices: new InMemTable([]),
      expenses: new InMemTable([]),
      followUps: new InMemTable([]),
    };

    const mockPrisma = createMockPrismaWithStore(store);
    const dbA = createTenantClient("org-A", mockPrisma as any);
    const dbB = createTenantClient("org-B", mockPrisma as any);

    // Payments
    const paymentsA = await dbA.paymentEntry.findMany();
    expect(paymentsA.map((p: any) => p.id)).toEqual(["pay-a1"]);

    const paymentsB = await dbB.paymentEntry.findMany();
    expect(paymentsB.map((p: any) => p.id)).toEqual(["pay-b1"]);

    // Vendors
    const vendorsA = await dbA.vendor.findMany();
    expect(vendorsA.map((v: any) => v.id)).toEqual(["vend-a1"]);

    const vendorsB = await dbB.vendor.findMany();
    expect(vendorsB.map((v: any) => v.id)).toEqual(["vend-b1"]);
  });

  it("rejects cross-tenant contamination when mismatched organizationId is specified", async () => {
    const store = {
      customers: new InMemTable([]),
      invoices: new InMemTable([]),
      paymentEntries: new InMemTable([]),
      vendors: new InMemTable([]),
      vendorInvoices: new InMemTable([]),
      expenses: new InMemTable([]),
      followUps: new InMemTable([]),
    };

    const mockPrisma = createMockPrismaWithStore(store);
    const dbA = createTenantClient("org-A", mockPrisma as any);

    // Attempt to query with Org B id via Org A client
    await expect(
      dbA.customer.findMany({
        where: { organizationId: "org-B" },
      })
    ).rejects.toThrowError(/TENANT_CROSS_CONTAMINATION_DETECTED/);

    // Attempt to insert with Org B id via Org A client
    await expect(
      dbA.customer.create({
        data: { name: "Illegal Customer", organizationId: "org-B" },
      })
    ).rejects.toThrowError(/TENANT_CROSS_CONTAMINATION_DETECTED/);

    // Attempt to update with Org B id via Org A client
    await expect(
      dbA.customer.update({
        where: { id: "c1", organizationId: "org-B" },
        data: { name: "Illegal Update" },
      })
    ).rejects.toThrowError(/TENANT_CROSS_CONTAMINATION_DETECTED/);
  });

  it("isolates aggregate calculations (_sum) strictly by tenant", async () => {
    const store = {
      customers: new InMemTable([]),
      invoices: new InMemTable([
        {
          id: "i-a1",
          organizationId: "org-A",
          invoiceAmount: new Prisma.Decimal("10000.00"),
          outstandingAmount: new Prisma.Decimal("10000.00"),
        },
        {
          id: "i-a2",
          organizationId: "org-A",
          invoiceAmount: new Prisma.Decimal("25000.00"),
          outstandingAmount: new Prisma.Decimal("25000.00"),
        },
        {
          id: "i-b1",
          organizationId: "org-B",
          invoiceAmount: new Prisma.Decimal("80000.00"),
          outstandingAmount: new Prisma.Decimal("80000.00"),
        },
      ]),
      paymentEntries: new InMemTable([
        { id: "p-a1", organizationId: "org-A", amount: new Prisma.Decimal("5000.00") },
        { id: "p-b1", organizationId: "org-B", amount: new Prisma.Decimal("30000.00") },
      ]),
      vendors: new InMemTable([]),
      vendorInvoices: new InMemTable([]),
      expenses: new InMemTable([]),
      followUps: new InMemTable([]),
    };

    const mockPrisma = createMockPrismaWithStore(store);
    const dbA = createTenantClient("org-A", mockPrisma as any);
    const dbB = createTenantClient("org-B", mockPrisma as any);

    const aggInvoicesA = await dbA.invoice.aggregate({
      _sum: { invoiceAmount: true, outstandingAmount: true },
    });
    expect(aggInvoicesA._sum.invoiceAmount.toString()).toBe("35000");
    expect(aggInvoicesA._sum.outstandingAmount.toString()).toBe("35000");

    const aggInvoicesB = await dbB.invoice.aggregate({
      _sum: { invoiceAmount: true, outstandingAmount: true },
    });
    expect(aggInvoicesB._sum.invoiceAmount.toString()).toBe("80000");
    expect(aggInvoicesB._sum.outstandingAmount.toString()).toBe("80000");

    const aggPaymentsA = await dbA.paymentEntry.aggregate({
      _sum: { amount: true },
    });
    expect(aggPaymentsA._sum.amount.toString()).toBe("5000");

    const aggPaymentsB = await dbB.paymentEntry.aggregate({
      _sum: { amount: true },
    });
    expect(aggPaymentsB._sum.amount.toString()).toBe("30000");
  });
});
