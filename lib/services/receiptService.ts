/**
 * Receivables ledger writes (P2-T2a, ADR 0012). Run inside `withTenantTransaction`.
 *
 * The invoice row is locked first, so receipts recorded at the same moment are applied one
 * after the other and can never overpay. The balance is recomputed from the ledger (not the
 * cached columns), then the cache on the invoice is updated in the same transaction, with
 * audit rows for the receipt, the allocation and the invoice change.
 */
import { applyAllocation, type ApplyResult, type LedgerTotals } from "@/lib/domain/receivables/ledger";
import { d, zero, type Decimal } from "@/lib/money";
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
  const allocation = await tx.receiptAllocation.create({
    data: { receiptId: receipt.id, invoiceId: bill.id, amount: input.amount },
  });
  const updated = await tx.invoice.update({
    where: { id: bill.id },
    data: { paidAmount: result.paidAmount, outstandingAmount: result.outstanding, status: result.status },
  });

  const actorId = input.actorId;
  await writeAudit(tx, { actorId, entity: "Receipt", entityId: receipt.id, action: "CREATE", after: receipt });
  await writeAudit(tx, {
    actorId,
    entity: "ReceiptAllocation",
    entityId: allocation.id,
    action: "CREATE",
    after: allocation,
  });
  await writeAudit(tx, { actorId, entity: "Invoice", entityId: bill.id, action: "UPDATE", before: bill, after: updated });
  return result;
}
