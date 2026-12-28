/**
 * Payment promises (P2-T5a). Writes run inside `withTenantTransaction`; reads take the
 * tenant-scoped client. Kept / broken / open comes from lib/domain/receivables/promises.ts.
 */
import { checkPromise, evaluatePromises, type PromiseCheck, type PromiseOutcome } from "@/lib/domain/receivables/promises";
import { d, type Decimal } from "@/lib/money";
import { addDays, todayIST } from "@/lib/utils/date";
import { writeAudit } from "@/lib/audit";
import type { getTenantClient } from "@/lib/db/tenant";

// reason: interactive transaction client type is not exported by Prisma (see withTenantTransaction)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any;
type Db = ReturnType<typeof getTenantClient>;

export interface PromiseInput {
  organizationId: string;
  customerId: string;
  invoiceId?: string | null;
  followUpId?: string | null;
  amount: Decimal;
  madeOn: Date;
  promisedFor: Date;
  assigneeId?: string | null;
  notes?: string | null;
  actorId: string;
}

export type RecordPromiseResult =
  | { ok: true; id: string }
  | Exclude<PromiseCheck, { ok: true }>
  | { ok: false; error: "CUSTOMER_NOT_FOUND" | "INVOICE_NOT_THIS_CUSTOMER" | "ASSIGNEE_NOT_A_MEMBER" };

/** Logs a promise to pay, with an audit row. Refusals write nothing. */
export async function recordPromise(tx: Tx, input: PromiseInput): Promise<RecordPromiseResult> {
  const check = checkPromise(input, todayIST());
  if (!check.ok) return check;
  const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } });
  if (!customer) return { ok: false, error: "CUSTOMER_NOT_FOUND" };
  if (input.invoiceId) {
    const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId }, select: { customerId: true } });
    if (!inv || inv.customerId !== input.customerId) return { ok: false, error: "INVOICE_NOT_THIS_CUSTOMER" };
  }
  if (input.assigneeId) {
    // Membership is not a tenant model: filter by the organization explicitly.
    const member = await tx.membership.findFirst({
      where: { organizationId: input.organizationId, userId: input.assigneeId },
      select: { id: true },
    });
    if (!member) return { ok: false, error: "ASSIGNEE_NOT_A_MEMBER" };
  }
  const row = await tx.paymentPromise.create({
    data: {
      customerId: input.customerId,
      invoiceId: input.invoiceId ?? null,
      followUpId: input.followUpId ?? null,
      amount: input.amount,
      madeOn: input.madeOn,
      promisedFor: input.promisedFor,
      assigneeId: input.assigneeId ?? null,
      notes: input.notes ?? null,
      createdById: input.actorId,
    },
  });
  await writeAudit(tx, { actorId: input.actorId, entity: "PaymentPromise", entityId: row.id, action: "CREATE", after: row });
  return { ok: true, id: row.id };
}

export type PromiseRow = {
  id: string;
  customerId: string;
  customerName: string;
  invoiceId: string | null;
  invoiceNo: string | null;
  amount: Decimal;
  madeOn: Date;
  promisedFor: Date;
  assigneeId: string | null;
  notes: string | null;
} & PromiseOutcome;

type StoredPromise = {
  id: string;
  customerId: string;
  invoiceId: string | null;
  amount: Decimal;
  madeOn: Date;
  promisedFor: Date;
  assigneeId: string | null;
  notes: string | null;
  customer: { name: string };
  invoice: { invoiceNo: string } | null;
};

/**
 * Promises due from `sinceDays` ago onwards (all open ones included), each with its outcome.
 * Receipts are read for the same customers from the earliest promise date; opening receipts are
 * left out (they weren't paid after any promise).
 */
export async function listPromises(
  db: Db,
  opts: { customerId?: string; sinceDays?: number; today?: Date } = {}
): Promise<PromiseRow[]> {
  const today = opts.today ?? todayIST();
  const since = addDays(today, -(opts.sinceDays ?? 90));
  const promises: StoredPromise[] = await db.paymentPromise.findMany({
    where: { promisedFor: { gte: since }, ...(opts.customerId ? { customerId: opts.customerId } : {}) },
    orderBy: [{ promisedFor: "asc" }, { createdAt: "asc" }],
    include: { customer: { select: { name: true } }, invoice: { select: { invoiceNo: true } } },
  });
  if (promises.length === 0) return [];
  const customerIds = [...new Set(promises.map((p) => p.customerId))];
  const earliest = promises.reduce((m, p) => (p.madeOn < m ? p.madeOn : m), promises[0].madeOn);
  // Earlier promises (before the window) are evaluated too, so they consume their receipts first.
  const older: StoredPromise[] = await db.paymentPromise.findMany({
    where: { customerId: { in: customerIds }, promisedFor: { lt: since, gte: earliest } },
    include: { customer: { select: { name: true } }, invoice: { select: { invoiceNo: true } } },
  });
  const receipts: { customerId: string; amount: Decimal; receivedOn: Date }[] = await db.receipt.findMany({
    where: { customerId: { in: customerIds }, isOpening: false, receivedOn: { gte: earliest } },
    select: { customerId: true, amount: true, receivedOn: true },
  });
  const outcomes = evaluatePromises(
    [...older, ...promises].map((p) => ({ ...p, amount: d(p.amount) })),
    receipts.map((r) => ({ ...r, amount: d(r.amount) })),
    today
  );
  return promises.map((p) => ({
    id: p.id,
    customerId: p.customerId,
    customerName: p.customer.name,
    invoiceId: p.invoiceId,
    invoiceNo: p.invoice?.invoiceNo ?? null,
    amount: d(p.amount),
    madeOn: p.madeOn,
    promisedFor: p.promisedFor,
    assigneeId: p.assigneeId,
    notes: p.notes,
    ...outcomes.get(p.id)!,
  }));
}
