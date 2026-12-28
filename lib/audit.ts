/**
 * Audit log (P1-T6). Every money-affecting mutation calls `writeAudit(tx, …)` with the
 * transaction client from `withTenantTransaction`, so the audit row and the change commit
 * or roll back together. Audit rows are append-only (the app role cannot update/delete).
 */
import { Decimal } from "@/lib/money";

/** Models whose changes are audited. */
export const AUDITED_ENTITIES = [
  "Invoice",
  "PaymentEntry", // deprecated (P2-T2a): history only
  "Receipt",
  "ReceiptAllocation",
  "Adjustment",
  "CreditNote",
  "PaymentPromise", // P2-T5a
  "Customer", // P2-T4a: party details (GSTIN, credit limit)
  "Vendor", // P2-T4a: party details (GSTIN, Udyam, agreement terms)
  "VendorInvoice",
  "VendorPayment",
  "Expense",
  "BankBalanceSnapshot", // P4-T1: bank balance entries (added, removed)
  "Commitment", // P4-T1: known future payments (salary, rent, EMI, tax)
  "ImportBatch", // P3-T1a: commit and rollback of an import (one entry per batch, ADR 0005)
  // Not money, but changes to who has access are audited too (P1-T7b).
  "Membership",
] as const;
export type AuditedEntity = (typeof AUDITED_ENTITIES)[number];

export type AuditAction = "CREATE" | "UPDATE" | "DELETE";

export interface AuditEntry {
  actorId: string;
  entity: AuditedEntity;
  entityId: string;
  action: AuditAction;
  /** Row before the change; required for UPDATE and DELETE. */
  before?: unknown;
  /** Row after the change; required for CREATE and UPDATE. */
  after?: unknown;
}

export type AuditJson = string | number | boolean | null | AuditJson[] | { [k: string]: AuditJson };

/**
 * Converts a row to JSON for the audit log without losing precision:
 * Decimal → exact string ("1180.00"), Date → ISO-8601 UTC, undefined keys dropped.
 */
export function toAuditJson(value: unknown): AuditJson {
  if (value === null || value === undefined) return null;
  if (Decimal.isDecimal(value)) return (value as Decimal).toFixed();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(toAuditJson);
  if (typeof value === "object") {
    const out: { [k: string]: AuditJson } = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = toAuditJson(v);
    }
    return out;
  }
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  return String(value);
}

/** Throws (programmer error) when an entry is missing the state its action needs. */
export function validateAuditEntry(entry: AuditEntry): void {
  if (!entry.actorId) throw new Error("AUDIT_INVALID: actorId is required");
  if (!entry.entityId) throw new Error("AUDIT_INVALID: entityId is required");
  if (entry.action !== "CREATE" && entry.before === undefined) {
    throw new Error(`AUDIT_INVALID: ${entry.action} needs 'before'`);
  }
  if (entry.action !== "DELETE" && entry.after === undefined) {
    throw new Error(`AUDIT_INVALID: ${entry.action} needs 'after'`);
  }
}

/** Minimal shape of the tenant transaction client needed here. */
interface AuditTx {
  auditLog: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
}

/**
 * Writes one audit row inside the caller's transaction. `organizationId` is added by the
 * tenant client. Must be called with the `tx` from `withTenantTransaction`, never a fresh client.
 */
export async function writeAudit(tx: AuditTx, entry: AuditEntry): Promise<void> {
  validateAuditEntry(entry);
  const data: Record<string, unknown> = {
    actorId: entry.actorId,
    entity: entry.entity,
    entityId: entry.entityId,
    action: entry.action,
  };
  if (entry.before !== undefined) data.before = toAuditJson(entry.before);
  if (entry.after !== undefined) data.after = toAuditJson(entry.after);
  await tx.auditLog.create({ data });
}

export interface FieldChange {
  field: string;
  from: AuditJson | undefined;
  to: AuditJson | undefined;
}

/** Fields that differ between two audit snapshots (for the audit page). Ignores bookkeeping fields. */
export function diffAudit(before: AuditJson, after: AuditJson): FieldChange[] {
  const IGNORE = new Set(["id", "organizationId", "createdAt"]);
  const b = (
    before && typeof before === "object" && !Array.isArray(before) ? before : {}
  ) as Record<string, AuditJson>;
  const a = (after && typeof after === "object" && !Array.isArray(after) ? after : {}) as Record<
    string,
    AuditJson
  >;
  const fields = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((f) => !IGNORE.has(f));
  return fields
    .filter((f) => JSON.stringify(b[f]) !== JSON.stringify(a[f]))
    .map((f) => ({ field: f, from: b[f], to: a[f] }));
}
