import { AsyncLocalStorage } from "node:async_hooks";
import { prisma } from "@/lib/db/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";

/**
 * Resolves the active organizationId from the NextAuth server session.
 * Throws if no authenticated session or organization context exists.
 */
export async function getSessionOrgId(): Promise<string> {
  const session = await getServerSession(authOptions);
  const orgId = session?.user?.organizationId;
  if (!orgId) {
    throw new Error("UNAUTHORIZED: Active organization context required");
  }
  return orgId;
}

/**
 * All domain models that must be strictly scoped by organizationId.
 */
export const TENANT_MODELS = [
  "Customer",
  "Invoice",
  "FollowUp",
  "PaymentEntry",
  "Vendor",
  "ExpenseCategory",
  "Expense",
  "VendorInvoice",
  "VendorPayment",
] as const;

export type TenantModelName = (typeof TENANT_MODELS)[number];

interface TenantContext {
  organizationId: string;
}

const tenantStorage = new AsyncLocalStorage<TenantContext>();

/**
 * Returns current tenant context if inside withTenant(), or undefined.
 */
export function getTenantContext(): TenantContext | undefined {
  return tenantStorage.getStore();
}

/**
 * Returns current tenant context or throws if not inside withTenant().
 */
export function requireTenantContext(): TenantContext {
  const ctx = getTenantContext();
  if (!ctx?.organizationId) {
    throw new Error(
      "TENANT_CONTEXT_MISSING: Operation requires tenant context. Use withTenant(orgId, ...) or getTenantClient(orgId)."
    );
  }
  return ctx;
}

/**
 * Runs the given callback inside a scoped tenant context.
 */
export async function withTenant<T>(
  orgId: string,
  fn: () => Promise<T>
): Promise<T> {
  if (!orgId) {
    throw new Error("INVALID_TENANT_ID: organizationId must be a non-empty string");
  }
  return tenantStorage.run({ organizationId: orgId }, fn);
}

function checkAndInjectWhere(args: any, orgId: string) {
  if (!args) {
    args = {};
  }
  if (!args.where) {
    args.where = {};
  }
  if (args.where.organizationId && args.where.organizationId !== orgId) {
    throw new Error(
      `TENANT_CROSS_CONTAMINATION_DETECTED: Query attempted to query organizationId '${args.where.organizationId}' using tenant client for '${orgId}'`
    );
  }
  args.where.organizationId = orgId;
  return args;
}

function checkAndInjectData(args: any, orgId: string) {
  if (!args) {
    args = {};
  }
  if (!args.data) {
    args.data = {};
  }
  if (args.data.organizationId && args.data.organizationId !== orgId) {
    throw new Error(
      `TENANT_CROSS_CONTAMINATION_DETECTED: Create attempted to specify organizationId '${args.data.organizationId}' using tenant client for '${orgId}'`
    );
  }
  args.data.organizationId = orgId;
  return args;
}

function checkAndInjectDataMany(args: any, orgId: string) {
  if (!args || !args.data) return args;
  if (Array.isArray(args.data)) {
    for (const item of args.data) {
      if (item.organizationId && item.organizationId !== orgId) {
        throw new Error(
          `TENANT_CROSS_CONTAMINATION_DETECTED: CreateMany attempted to specify organizationId '${item.organizationId}' using tenant client for '${orgId}'`
        );
      }
      item.organizationId = orgId;
    }
  } else {
    checkAndInjectData(args, orgId);
  }
  return args;
}

/**
 * Creates a tenant-scoped Prisma client extension that intercepts
 * all query operations on tenant models to inject organizationId.
 */
export function createTenantClient<TClient extends { $extends: any }>(
  orgId: string,
  client?: TClient
) {
  if (!orgId) {
    throw new Error("INVALID_TENANT_ID: organizationId must be a non-empty string");
  }

  const extension = {
    name: "tenant-extension",
    query: {
      $allModels: {
        async findUnique({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async findUniqueOrThrow({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async findMany({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async findFirst({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async findFirstOrThrow({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async count({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async aggregate({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async groupBy({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async create({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectData(args, orgId);
          }
          return query(args);
        },
        async createMany({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectDataMany(args, orgId);
          }
          return query(args);
        },
        async update({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async updateMany({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async delete({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
        async deleteMany({ model, args, query }: any) {
          if (TENANT_MODELS.includes(model as any)) {
            checkAndInjectWhere(args, orgId);
          }
          return query(args);
        },
      },
    },
  };

  return client ? (client as any).$extends(extension) : prisma.$extends(extension);
}

/**
 * Returns a tenant-scoped Prisma client. If orgId is not provided,
 * retrieves organizationId from the active AsyncLocalStorage context.
 */
export function getTenantClient(orgId?: string) {
  const activeOrgId = orgId ?? requireTenantContext().organizationId;
  return createTenantClient(activeOrgId);
}

/**
 * Resolves the active organizationId from the NextAuth session and returns
 * the organizationId, authenticated session, and tenant-scoped Prisma client.
 * Throws if no active session or organization context exists.
 */
export async function getSessionTenant() {
  const session = await getServerSession(authOptions);
  const orgId = session?.user?.organizationId;
  if (!orgId) {
    throw new Error("UNAUTHORIZED: Active organization context required");
  }
  const db = getTenantClient(orgId);
  return { orgId, session, db };
}

/**
 * Runs a transactional operation setting PostgreSQL session variable
 * `app.current_org` for Row-Level Security (RLS) enforcement.
 */
export async function withTenantTransaction<T>(
  orgId: string,
  // reason: Prisma interactive transaction client with extensions requires polymorphic client inference
  fn: (tx: any) => Promise<T>
): Promise<T> {
  const sanitizedOrgId = orgId.replace(/[^a-zA-Z0-9_-]/g, "");
  return prisma.$transaction(async (baseTx: any) => {
    await baseTx.$executeRawUnsafe(`SET LOCAL app.current_org = '${sanitizedOrgId}'`);
    const tenantTx = createTenantClient(orgId, baseTx);
    return withTenant(orgId, () => fn(tenantTx));
  });
}

