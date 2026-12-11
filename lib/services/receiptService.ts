/**
 * Receivables ledger writes (P2-T2a, ADR 0012). Run inside `withTenantTransaction`.
 *
 * The invoice row is locked first, so receipts recorded at the same moment are applied one
 * after the other and can never overpay. The balance is recomputed from the ledger (not the
 * cached columns), then the cache on the invoice is updated in the same transaction, with
 * audit rows for the receipt, the allocation and the invoice change.
 *
 * P2-T2b: a receipt can be split across several of the customer's invoices; the rest stays
 * on account and can be applied later. Lock order is always receipt, then invoices by id.
 */
import {
  applyAllocation,
  applyEntry,
  invoiceBalance,
  type ApplyResult,
  type InvoiceBalance,
  type LedgerTotals,
} from "@/lib/domain/receivables/ledger";
import {
  checkAllocation,
  suggestAllocation,
  type AllocationError,
  type AllocationLine,
  type OpenInvoice,
} from "@/lib/domain/receivables/allocation";
import { d, isPositive, sub, zero, type Decimal } from "@/lib/money";
import { writeAudit } from "@/lib/audit";

// reason: interactive transaction client type is not exported by Prisma (see withTenantTransaction)
type Tx = any;

export interface ReceiptInput {
  invoiceId: string;
  amount: Decimal;
  receivedOn: Date;
  method: string;
  reference?: string | null;
  notes?: string | null;
  /** Amount already paid when the invoice was entered: kept out of collections. */
  isOpening?: boolean;
  actorId: string;
}

export type RecordReceiptResult = ApplyResult | { ok: false; error: "INVOICE_NOT_FOUND" };

const sum = (agg: { _sum: { amount: unknown } }): Decimal =>
  agg._sum.amount == null ? zero() : d(String(agg._sum.amount));

/** Ledger sums for one invoice: the source of truth for its balance. */
export async function readLedgerTotals(
  tx: Tx,
  invoice: { id: string; invoiceAmount: unknown; gstAmount: unknown }
): Promise<LedgerTotals> {
  const where = { invoiceId: invoice.id };
  const [allocated, adjusted, credited] = await Promise.all([
    tx.receiptAllocation.aggregate({ _sum: { amount: true }, where }),
    tx.adjustment.aggregate({ _sum: { amount: true }, where }),
    tx.creditNote.aggregate({ _sum: { amount: true }, where }),
  ]);
  return {
    invoiceAmount: d(String(invoice.invoiceAmount)),
    gstAmount: invoice.gstAmount == null ? null : d(String(invoice.gstAmount)),
    allocated: sum(allocated),
    adjusted: sum(adjusted),
    credited: sum(credited),
  };
}

/** Ledger sums for several invoices in three grouped queries (instead of three per invoice). */
async function readLedgerTotalsMany(
  tx: Tx,
  bills: readonly { id: string; invoiceAmount: unknown; gstAmount: unknown }[]
): Promise<Map<string, LedgerTotals>> {
  const ids = bills.map((b) => b.id);
  const where = { invoiceId: { in: ids } };
  const by = { by: ["invoiceId"], _sum: { amount: true }, where } as const;
  const [allocated, adjusted, credited] = await Promise.all([
    tx.receiptAllocation.groupBy(by),
    tx.adjustment.groupBy(by),
    tx.creditNote.groupBy(by),
  ]);
  const index = (rows: { invoiceId: string; _sum: { amount: unknown } }[]) =>
    new Map(rows.map((r) => [r.invoiceId, sum(r)]));
  const [a, j, c] = [index(allocated), index(adjusted), index(credited)];
  return new Map(
    bills.map((b) => [
      b.id,
      {
        invoiceAmount: d(String(b.invoiceAmount)),
        gstAmount: b.gstAmount == null ? null : d(String(b.gstAmount)),
        allocated: a.get(b.id) ?? zero(),
        adjusted: j.get(b.id) ?? zero(),
        credited: c.get(b.id) ?? zero(),
      },
    ])
  );
}

/** Record a receipt from the invoice's customer and allocate all of it to that invoice. */
export async function recordReceiptForInvoice(tx: Tx, input: ReceiptInput): Promise<RecordReceiptResult> {
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${input.invoiceId} FOR UPDATE`;
  const bill = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
  if (!bill) return { ok: false, error: "INVOICE_NOT_FOUND" };

  const result = applyAllocation(await readLedgerTotals(tx, bill), input.amount);
  if (!result.ok) return result;

  const receipt = await tx.receipt.create({
    data: {
      customerId: bill.customerId,
      amount: input.amount,
      receivedOn: input.receivedOn,
      method: input.method,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      isOpening: input.isOpening ?? false,
    },
  });
  await writeAudit(tx, {
    actorId: input.actorId,
    entity: "Receipt",
    entityId: receipt.id,
    action: "CREATE",
    after: receipt,
  });
  await writeAllocation(tx, receipt.id, { bill, amount: input.amount, balance: result }, input.actorId);
  return result;
}

// ── P2-T2b: one receipt across several invoices, money on account ─────────────────────────

/** One planned allocation: the locked invoice, the amount, and its balance afterwards. */
interface Step {
  bill: { id: string } & Record<string, unknown>;
  amount: Decimal;
  balance: InvoiceBalance;
}

/** Writes one allocation, updates the invoice's cached balance and audits both. */
async function writeAllocation(tx: Tx, receiptId: string, step: Step, actorId: string) {
  const allocation = await tx.receiptAllocation.create({
    data: { receiptId, invoiceId: step.bill.id, amount: step.amount },
  });
  const updated = await tx.invoice.update({
    where: { id: step.bill.id },
    data: {
      paidAmount: step.balance.paidAmount,
      outstandingAmount: step.balance.outstanding,
      status: step.balance.status,
    },
  });
  await writeAudit(tx, {
    actorId,
    entity: "ReceiptAllocation",
    entityId: allocation.id,
    action: "CREATE",
    after: allocation,
  });
  await writeAudit(tx, {
    actorId,
    entity: "Invoice",
    entityId: step.bill.id,
    action: "UPDATE",
    before: step.bill,
    after: updated,
  });
}

type LockedInvoice = {
  id: string;
  customerId: string;
  dueDate: Date;
  invoiceDate: Date;
  invoiceAmount: unknown;
  gstAmount: unknown;
} & Record<string, unknown>;

/** How to split the money: lines the user typed, or oldest invoices first. */
export type AllocationRequest = { lines: AllocationLine[] } | { oldestFirst: true };

export type ReceiptError =
  | AllocationError
  | { code: "CUSTOMER_NOT_FOUND" | "RECEIPT_NOT_FOUND" | "NOTHING_ON_ACCOUNT" | "NOTHING_TO_APPLY" }
  | { code: "AMOUNT_NOT_POSITIVE" | "AMOUNT_MORE_THAN_2_DECIMALS" };

export type ReceiptResult =
  | { ok: true; receiptId: string; allocated: Decimal; onAccount: Decimal; invoices: number }
  | { ok: false; error: ReceiptError };

type Plan = { ok: true; steps: Step[]; total: Decimal; unallocated: Decimal } | { ok: false; error: ReceiptError };

/**
 * Locks the invoices involved (in id order, so two receipts never wait on each other in a
 * cycle), reads each balance from the ledger and checks the split. Nothing is written.
 * Oldest first locks the customer's invoices that still show an outstanding amount.
 */
async function planAllocations(
  tx: Tx,
  customerId: string,
  available: Decimal,
  request: AllocationRequest
): Promise<Plan> {
  let bills: LockedInvoice[];
  if ("lines" in request) {
    if (request.lines.length === 0) return { ok: true, steps: [], total: zero(), unallocated: available };
    const ids = [...new Set(request.lines.map((l) => l.invoiceId))].sort();
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
    bills = await tx.invoice.findMany({ where: { id: { in: ids } } });
  } else {
    // All the customer's invoices, not only those whose cached balance is > 0: which ones are
    // open is decided from the ledger, so a stale cache can't make an invoice be skipped.
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE "customerId" = ${customerId} ORDER BY id FOR UPDATE`;
    bills = await tx.invoice.findMany({ where: { customerId } });
  }

  const totals = await readLedgerTotalsMany(tx, bills);
  const open: OpenInvoice[] = [];
  for (const bill of bills) {
    const balance = invoiceBalance(totals.get(bill.id)!);
    open.push({
      id: bill.id,
      customerId: bill.customerId,
      dueDate: bill.dueDate,
      invoiceDate: bill.invoiceDate,
      outstanding: balance.ok ? balance.outstanding : zero(),
    });
  }

  const lines = "lines" in request ? request.lines : suggestAllocation(available, open);
  // Oldest first that finds nothing to pay must not quietly turn the money into an advance.
  if (!("lines" in request) && lines.length === 0) return { ok: false, error: { code: "NOTHING_TO_APPLY" } };
  const check = checkAllocation(available, lines, open, customerId);
  if (!check.ok) return check;

  const byId = new Map(bills.map((b) => [b.id, b]));
  const steps: Step[] = [];
  for (const line of lines) {
    const balance = applyAllocation(totals.get(line.invoiceId)!, line.amount);
    // checkAllocation already compared with the same ledger balance; this is a second guard.
    if (!balance.ok) {
      return { ok: false, error: { code: "EXCEEDS_INVOICE", invoiceId: line.invoiceId, outstanding: balance.outstanding } };
    }
    steps.push({ bill: byId.get(line.invoiceId)!, amount: line.amount, balance });
  }
  return { ok: true, steps, total: check.total, unallocated: check.unallocated };
}

export interface CustomerReceiptInput {
  customerId: string;
  amount: Decimal;
  receivedOn: Date;
  method: string;
  reference?: string | null;
  notes?: string | null;
  allocation: AllocationRequest;
  actorId: string;
}

/**
 * Records money received from a customer and splits it across their invoices. Whatever isn't
 * allocated stays on account (an advance) and can be applied later with `allocateReceipt`.
 */
export async function recordCustomerReceipt(tx: Tx, input: CustomerReceiptInput): Promise<ReceiptResult> {
  if (!isPositive(input.amount)) return { ok: false, error: { code: "AMOUNT_NOT_POSITIVE" } };
  if (input.amount.decimalPlaces() > 2) return { ok: false, error: { code: "AMOUNT_MORE_THAN_2_DECIMALS" } };
  const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } });
  if (!customer) return { ok: false, error: { code: "CUSTOMER_NOT_FOUND" } };

  const plan = await planAllocations(tx, input.customerId, input.amount, input.allocation);
  if (!plan.ok) return plan;

  const receipt = await tx.receipt.create({
    data: {
      customerId: input.customerId,
      amount: input.amount,
      receivedOn: input.receivedOn,
      method: input.method,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
    },
  });
  await writeAudit(tx, { actorId: input.actorId, entity: "Receipt", entityId: receipt.id, action: "CREATE", after: receipt });
  for (const step of plan.steps) await writeAllocation(tx, receipt.id, step, input.actorId);
  return { ok: true, receiptId: receipt.id, allocated: plan.total, onAccount: plan.unallocated, invoices: plan.steps.length };
}

/** Money of a receipt not yet applied to any invoice. */
export async function unallocatedOf(tx: Tx, receipt: { id: string; amount: unknown }): Promise<Decimal> {
  const agg = await tx.receiptAllocation.aggregate({ _sum: { amount: true }, where: { receiptId: receipt.id } });
  return sub(d(String(receipt.amount)), sum(agg));
}

/** Applies money a receipt holds on account to the customer's invoices. */
export async function allocateReceipt(
  tx: Tx,
  input: { receiptId: string; allocation: AllocationRequest; actorId: string }
): Promise<ReceiptResult> {
  // Receipt first, then invoices: the same lock order as recording, so no deadlock cycle.
  await tx.$queryRaw`SELECT id FROM "Receipt" WHERE id = ${input.receiptId} FOR UPDATE`;
  const receipt = await tx.receipt.findUnique({ where: { id: input.receiptId } });
  if (!receipt) return { ok: false, error: { code: "RECEIPT_NOT_FOUND" } };
  const available = await unallocatedOf(tx, receipt);
  if (!isPositive(available)) return { ok: false, error: { code: "NOTHING_ON_ACCOUNT" } };

  const plan = await planAllocations(tx, receipt.customerId, available, input.allocation);
  if (!plan.ok) return plan;
  if (plan.steps.length === 0) return { ok: false, error: { code: "NOTHING_TO_APPLY" } };
  for (const step of plan.steps) await writeAllocation(tx, receipt.id, step, input.actorId);
  return { ok: true, receiptId: receipt.id, allocated: plan.total, onAccount: plan.unallocated, invoices: plan.steps.length };
}

// ── P2-T2c: adjustments and credit notes ─────────────────────────────────────────────────

export const ADJUSTMENT_TYPES = ["TDS", "DISCOUNT", "SHORT_PAY", "WRITE_OFF"] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export type SettlementResult =
  | ApplyResult
  | { ok: false; error: "INVOICE_NOT_FOUND" | "CREDIT_NOTE_NO_TAKEN" | "BEFORE_INVOICE_DATE" };

/**
 * Shared path for non-cash settlements: lock the invoice, read its balance from the ledger,
 * check the entry fits, write (and audit) the row, update the cached balance and audit that.
 */
async function settle(
  tx: Tx,
  invoiceId: string,
  kind: "adjusted" | "credited",
  amount: Decimal,
  on: Date,
  actorId: string,
  /** Creates the adjustment or credit note and audits it. */
  write: (bill: { id: string; customerId: string }) => Promise<void>
): Promise<SettlementResult> {
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE`;
  const bill = await tx.invoice.findUnique({ where: { id: invoiceId } });
  if (!bill) return { ok: false, error: "INVOICE_NOT_FOUND" };
  if (on < bill.invoiceDate) return { ok: false, error: "BEFORE_INVOICE_DATE" };

  const result = applyEntry(await readLedgerTotals(tx, bill), kind, amount);
  if (!result.ok) return result;

  await write(bill);
  const updated = await tx.invoice.update({
    where: { id: bill.id },
    data: { paidAmount: result.paidAmount, outstandingAmount: result.outstanding, status: result.status },
  });
  await writeAudit(tx, { actorId, entity: "Invoice", entityId: bill.id, action: "UPDATE", before: bill, after: updated });
  return result;
}

/** TDS, discount, short payment or write-off against one invoice. Not cash: paidAmount is unchanged. */
export async function recordAdjustment(
  tx: Tx,
  input: {
    invoiceId: string;
    type: AdjustmentType;
    amount: Decimal;
    adjustedOn: Date;
    notes?: string | null;
    actorId: string;
  }
): Promise<SettlementResult> {
  return settle(tx, input.invoiceId, "adjusted", input.amount, input.adjustedOn, input.actorId, async (bill) => {
    const row = await tx.adjustment.create({
      data: {
        invoiceId: bill.id,
        type: input.type,
        amount: input.amount,
        adjustedOn: input.adjustedOn,
        notes: input.notes ?? null,
      },
    });
    await writeAudit(tx, { actorId: input.actorId, entity: "Adjustment", entityId: row.id, action: "CREATE", after: row });
  });
}

/** A credit note issued to the invoice's customer against that invoice. Numbers are unique per company. */
export async function recordCreditNote(
  tx: Tx,
  input: {
    invoiceId: string;
    creditNoteNo: string;
    amount: Decimal;
    issuedOn: Date;
    notes?: string | null;
    actorId: string;
  }
): Promise<SettlementResult> {
  // Case-insensitive, so "CN-1" and "cn-1" aren't both accepted (the unique index is exact).
  const taken = await tx.creditNote.findFirst({
    where: { creditNoteNo: { equals: input.creditNoteNo, mode: "insensitive" } },
    select: { id: true },
  });
  if (taken) return { ok: false, error: "CREDIT_NOTE_NO_TAKEN" };
  return settle(tx, input.invoiceId, "credited", input.amount, input.issuedOn, input.actorId, async (bill) => {
    const row = await tx.creditNote.create({
      data: {
        customerId: bill.customerId,
        invoiceId: bill.id,
        creditNoteNo: input.creditNoteNo,
        issuedOn: input.issuedOn,
        amount: input.amount,
        notes: input.notes ?? null,
      },
    });
    await writeAudit(tx, { actorId: input.actorId, entity: "CreditNote", entityId: row.id, action: "CREATE", after: row });
  });
}
