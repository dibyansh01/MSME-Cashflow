import { describe, it, expect, vi } from "vitest";
import {
  withTenant,
  getTenantContext,
  requireTenantContext,
  createTenantClient,
  TENANT_MODELS,
} from "@/lib/db/tenant";

describe("Tenancy Foundation (P1-T3)", () => {
  describe("Context Isolation (withTenant & AsyncLocalStorage)", () => {
    it("provides tenant context within withTenant callback", async () => {
      expect(getTenantContext()).toBeUndefined();

      await withTenant("org-alpha", async () => {
        const ctx = getTenantContext();
        expect(ctx?.organizationId).toBe("org-alpha");
        expect(requireTenantContext().organizationId).toBe("org-alpha");
      });

      expect(getTenantContext()).toBeUndefined();
    });

    it("prevents context bleeding between concurrent withTenant executions", async () => {
      const runA = withTenant("org-A", async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return getTenantContext()?.organizationId;
      });

      const runB = withTenant("org-B", async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return getTenantContext()?.organizationId;
      });

      const [resA, resB] = await Promise.all([runA, runB]);
      expect(resA).toBe("org-A");
      expect(resB).toBe("org-B");
    });

    it("throws error when requireTenantContext is called outside withTenant", () => {
      expect(() => requireTenantContext()).toThrowError(/TENANT_CONTEXT_MISSING/);
    });
  });

  describe("Tenant Client Extension Query Scoping", () => {
    it("identifies all domain models requiring organizationId scoping", () => {
      expect(TENANT_MODELS).toContain("Customer");
      expect(TENANT_MODELS).toContain("Invoice");
      expect(TENANT_MODELS).toContain("FollowUp");
      expect(TENANT_MODELS).toContain("PaymentEntry");
      expect(TENANT_MODELS).toContain("Vendor");
      expect(TENANT_MODELS).toContain("ExpenseCategory");
      expect(TENANT_MODELS).toContain("Expense");
      expect(TENANT_MODELS).toContain("VendorInvoice");
      expect(TENANT_MODELS).toContain("VendorPayment");
    });

    it("injects organizationId into findMany where clause", async () => {
      let capturedArgs: any = null;
      const mockPrisma = {
        $extends: vi.fn((extension: any) => {
          return {
            customer: {
              findMany: async (args: any) => {
                const queryFn = extension.query?.customer?.findMany || extension.query?.$allModels?.findMany;
                if (queryFn) {
                  return queryFn({
                    model: "Customer",
                    operation: "findMany",
                    args,
                    query: async (finalArgs: any) => {
                      capturedArgs = finalArgs;
                      return [{ id: "c1", organizationId: "org-1" }];
                    },
                  });
                }
              },
            },
          };
        }),
      } as any;

      const tenantDb = createTenantClient("org-1", mockPrisma);
      await tenantDb.customer.findMany({ where: { location: "Mumbai" } });

      expect(capturedArgs).toBeDefined();
      expect(capturedArgs.where.organizationId).toBe("org-1");
      expect(capturedArgs.where.location).toBe("Mumbai");
    });

    it("injects organizationId into create data clause", async () => {
      let capturedArgs: any = null;
      const mockPrisma = {
        $extends: vi.fn((extension: any) => {
          return {
            invoice: {
              create: async (args: any) => {
                const queryFn = extension.query?.invoice?.create || extension.query?.$allModels?.create;
                if (queryFn) {
                  return queryFn({
                    model: "Invoice",
                    operation: "create",
                    args,
                    query: async (finalArgs: any) => {
                      capturedArgs = finalArgs;
                      return { id: "inv-1", ...finalArgs.data };
                    },
                  });
                }
              },
            },
          };
        }),
      } as any;

      const tenantDb = createTenantClient("org-1", mockPrisma);
      await tenantDb.invoice.create({
        data: {
          invoiceNo: "INV-001",
          invoiceAmount: 1000,
        },
      });

      expect(capturedArgs).toBeDefined();
      expect(capturedArgs.data.organizationId).toBe("org-1");
      expect(capturedArgs.data.invoiceNo).toBe("INV-001");
    });

    it("rejects mismatched organizationId override in query", async () => {
      const mockPrisma = {
        $extends: vi.fn((extension: any) => {
          return {
            customer: {
              findMany: async (args: any) => {
                const queryFn = extension.query?.$allModels?.findMany;
                return queryFn({
                  model: "Customer",
                  operation: "findMany",
                  args,
                  query: async () => [],
                });
              },
            },
          };
        }),
      } as any;

      const tenantDb = createTenantClient("org-1", mockPrisma);

      await expect(
        tenantDb.customer.findMany({
          where: { organizationId: "org-different" },
        })
      ).rejects.toThrowError(/TENANT_CROSS_CONTAMINATION_DETECTED/);
    });

    it("injects organizationId into findUnique where clause", async () => {
      let capturedArgs: any = null;
      const mockPrisma = {
        $extends: vi.fn((extension: any) => {
          return {
            customer: {
              findUnique: async (args: any) => {
                const queryFn = extension.query?.$allModels?.findUnique;
                return queryFn({
                  model: "Customer",
                  operation: "findUnique",
                  args,
                  query: async (finalArgs: any) => {
                    capturedArgs = finalArgs;
                    return { id: "cust-1", name: "Acme", organizationId: "org-1" };
                  },
                });
              },
            },
          };
        }),
      } as any;

      const tenantDb = createTenantClient("org-1", mockPrisma);
      const res = await tenantDb.customer.findUnique({
        where: { id: "cust-1" },
      });

      expect(res).toBeDefined();
      expect(capturedArgs).toBeDefined();
      expect(capturedArgs.where.id).toBe("cust-1");
      expect(capturedArgs.where.organizationId).toBe("org-1");
    });
  });
});

