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
  "Receipt",
  "ReceiptAllocation",
  "Adjustment",
  "CreditNote",
  "PaymentPromise",
  "ImportBatch",
  "ImportRow",
  "ImportMapping",
  "BankBalanceSnapshot",
  "Commitment",
  "Vendor",
  "ExpenseCategory",
  "Expense",
  "VendorInvoice",
  "VendorPayment",
  "AuditLog",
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

/**
 * How the tenant extension treats each Prisma operation:
 * - `where`: inject/verify `where.organizationId`
 * - `data`: inject/verify `data.organizationId` (single record)
 * - `dataMany`: inject/verify `organizationId` on every record in `data`
 * - `upsert`: scope `where`, inject into `create`, verify `update`
 * Operations not listed are passed through unchanged (none exist for tenant models today).
 */
const OPERATION_MODES = {
  findUnique: "where",
  findUniqueOrThrow: "where",
  findMany: "where",
  findFirst: "where",
  findFirstOrThrow: "where",
  count: "where",
  aggregate: "where",
  groupBy: "where",
  update: "where",
  updateMany: "where",
  updateManyAndReturn: "where",
  delete: "where",
  deleteMany: "where",
  create: "data",
  createMany: "dataMany",
  createManyAndReturn: "dataMany",
  upsert: "upsert",
} as const;

type OperationName = keyof typeof OPERATION_MODES;

function contamination(kind: string, found: unknown, orgId: string): Error {
  return new Error(
    `TENANT_CROSS_CONTAMINATION_DETECTED: ${kind} specified organizationId '${String(found)}' using tenant client for '${orgId}'`
  );
}

// reason: Prisma extension args are polymorphic across models and operations
function scopeRecord(record: any, orgId: string, kind: string) {
  if (record.organizationId && record.organizationId !== orgId) {
    throw contamination(kind, record.organizationId, orgId);
  }
  record.organizationId = orgId;
}

// reason: Prisma extension args are polymorphic across models and operations
function rejectForeignOrgInUpdate(data: any, orgId: string) {
  if (data && data.organizationId !== undefined && data.organizationId !== orgId) {
    throw contamination("Update", data.organizationId, orgId);
  }
}

/**
 * Injects/verifies organizationId on the args of one operation. Mutates and returns args.
 * Exported for unit tests.
 */
// reason: Prisma extension args are polymorphic across models and operations
export function scopeArgs(operation: OperationName, args: any, orgId: string) {
  const a = args ?? {};
  switch (OPERATION_MODES[operation]) {
    case "where":
      a.where = a.where ?? {};
      scopeRecord(a.where, orgId, "Query");
      if (operation.startsWith("update")) rejectForeignOrgInUpdate(a.data, orgId);
      break;
    case "data":
      a.data = a.data ?? {};
      scopeRecord(a.data, orgId, "Create");
      break;
    case "dataMany":
      if (Array.isArray(a.data)) {
        for (const item of a.data) scopeRecord(item, orgId, "CreateMany");
      } else if (a.data) {
        scopeRecord(a.data, orgId, "CreateMany");
      }
      break;
    case "upsert":
      a.where = a.where ?? {};
      scopeRecord(a.where, orgId, "Upsert");
      a.create = a.create ?? {};
      scopeRecord(a.create, orgId, "Upsert");
      rejectForeignOrgInUpdate(a.update, orgId);
      break;
  }
  return a;
}

function isTenantModel(model: string | undefined): boolean {
  return !!model && (TENANT_MODELS as readonly string[]).includes(model);
}

export interface TenantClientOptions {
  /**
   * When true, every tenant-model operation runs in a short batch transaction that first
   * sets `app.current_org`, so PostgreSQL RLS applies to reads as well as writes.
   * Defaults to true for the shared client and false when a client is passed in
   * (an interactive transaction that already set it, or a test double).
   */
  setRlsContext?: boolean;
}

/**
 * Creates a tenant-scoped Prisma client extension that intercepts
 * all query operations on tenant models to inject organizationId and,
 * by default, sets `app.current_org` for PostgreSQL RLS on each query.
 */
// reason: works over the base client, an interactive-transaction client, or a test double
export function createTenantClient<TClient extends { $extends: any }>(
  orgId: string,
  client?: TClient,
  options: TenantClientOptions = {}
) {
  if (!orgId) {
    throw new Error("INVALID_TENANT_ID: organizationId must be a non-empty string");
  }
  // reason: base may be the shared client, a transaction client, or a test double
  const base: any = client ?? prisma;
  const setRlsContext = options.setRlsContext ?? client === undefined;

  // reason: Prisma's extension callback params are untyped at the $allModels level
  const handler = (operation: OperationName) => async ({ model, args, query }: any) => {
    if (!isTenantModel(model)) {
      return query(args);
    }
    const scoped = scopeArgs(operation, args, orgId);
    if (!setRlsContext) {
      return query(scoped);
    }
    const [, result] = await base.$transaction([
      base.$executeRaw`SELECT set_config('app.current_org', ${orgId}, true)`,
      query(scoped),
    ]);
    return result;
  };

  const $allModels = Object.fromEntries(
    (Object.keys(OPERATION_MODES) as OperationName[]).map((op) => [op, handler(op)])
  );

  return base.$extends({ name: "tenant-extension", query: { $allModels } });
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
 *
 * Inside `fn`, use only the `tx` argument. Calling `getTenantClient()`, `getSessionTenant()`
 * or `authorize()` there opens a second pooled connection outside this transaction (its
 * writes won't roll back, and a small pool can deadlock).
 */
export async function withTenantTransaction<T>(
  orgId: string,
  // reason: Prisma interactive transaction client with extensions requires polymorphic client inference
  fn: (tx: any) => Promise<T>
): Promise<T> {
  if (!orgId) {
    throw new Error("INVALID_TENANT_ID: organizationId must be a non-empty string");
  }
  // Extend first, then open the transaction: an interactive-transaction client has no
  // $extends, but transactions opened on an extended client keep its query extension.
  // setRlsContext is false because the SET below covers the whole transaction.
  const scoped = createTenantClient(orgId, prisma, { setRlsContext: false });
  // reason: interactive transaction client type is not exported by Prisma
  return scoped.$transaction(async (tx: any) => {
    // Parameterised: orgId is sent as a bind value, never spliced into SQL.
    await tx.$executeRaw`SELECT set_config('app.current_org', ${orgId}, true)`;
    return withTenant(orgId, () => fn(tx));
  });
}
