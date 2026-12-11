/**
 * Splitting one customer receipt across several invoices (P2-T2b, ADR 0012). Pure.
 *
 * A receipt's money is either allocated to that customer's invoices or stays **on account**
 * (an advance): unallocated = receipt amount − Σ its allocations. Nothing here writes; the
 * receipt service locks the rows, reads the ledger and then calls these checks.
 *
 * Oldest first = earliest due date, then earliest invoice date, then id (so the order is
 * always the same). Each invoice gets min(money left, its outstanding).
 */
import { add, gt, isPositive, lt, sub, zero, type Decimal } from "@/lib/money";

export interface OpenInvoice {
  id: string;
  customerId: string;
  dueDate: Date;
  invoiceDate: Date;
  /** From the ledger (invoiceBalance), not the cached column. */
  outstanding: Decimal;
}

export interface AllocationLine {
  invoiceId: string;
  amount: Decimal;
}

export type AllocationError =
  | {
      code:
        | "NOT_POSITIVE"
        | "MORE_THAN_2_DECIMALS"
        | "DUPLICATE_INVOICE"
        | "INVOICE_NOT_FOUND"
        | "NOT_THIS_CUSTOMER";
      invoiceId: string;
    }
  | { code: "EXCEEDS_INVOICE"; invoiceId: string; outstanding: Decimal }
  | { code: "EXCEEDS_RECEIPT"; available: Decimal; requested: Decimal };

export type AllocationCheck =
  { ok: true; total: Decimal; unallocated: Decimal } | { ok: false; error: AllocationError };

const byAge = (a: OpenInvoice, b: OpenInvoice): number =>
  a.dueDate.getTime() - b.dueDate.getTime() ||
  a.invoiceDate.getTime() - b.invoiceDate.getTime() ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Invoices in the order money is applied: oldest due first. */
export function oldestFirst(invoices: readonly OpenInvoice[]): OpenInvoice[] {
  return [...invoices].sort(byAge);
}

/** Fills the oldest invoices first until `available` runs out. Skips settled invoices. */
export function suggestAllocation(
  available: Decimal,
  invoices: readonly OpenInvoice[]
): AllocationLine[] {
  const lines: AllocationLine[] = [];
  let left = available;
  for (const inv of oldestFirst(invoices)) {
    if (!isPositive(left)) break;
    if (!isPositive(inv.outstanding)) continue;
    const amount = lt(left, inv.outstanding) ? left : inv.outstanding;
    lines.push({ invoiceId: inv.id, amount });
    left = sub(left, amount);
  }
  return lines;
}

/**
 * Checks a split before anything is written: every line positive with at most 2 decimals, one
 * line per invoice, each invoice belongs to the receipt's customer and has that much
 * outstanding, and the lines together don't use more than the money available.
 * No lines at all is valid: the whole amount stays on account.
 */
export function checkAllocation(
  available: Decimal,
  lines: readonly AllocationLine[],
  invoices: readonly OpenInvoice[],
  customerId: string
): AllocationCheck {
  const byId = new Map(invoices.map((i) => [i.id, i]));
  const seen = new Set<string>();
  let total = zero();
  for (const line of lines) {
    const { invoiceId, amount } = line;
    if (!isPositive(amount)) return { ok: false, error: { code: "NOT_POSITIVE", invoiceId } };
    // Money is stored as DECIMAL(14,2); never let the database round silently.
    if (amount.decimalPlaces() > 2) {
      return { ok: false, error: { code: "MORE_THAN_2_DECIMALS", invoiceId } };
    }
    if (seen.has(invoiceId)) return { ok: false, error: { code: "DUPLICATE_INVOICE", invoiceId } };
    seen.add(invoiceId);
    const inv = byId.get(invoiceId);
    if (!inv) return { ok: false, error: { code: "INVOICE_NOT_FOUND", invoiceId } };
    if (inv.customerId !== customerId) {
      return { ok: false, error: { code: "NOT_THIS_CUSTOMER", invoiceId } };
    }
    if (gt(amount, inv.outstanding)) {
      return {
        ok: false,
        error: { code: "EXCEEDS_INVOICE", invoiceId, outstanding: inv.outstanding },
      };
    }
    total = add(total, amount);
  }
  if (gt(total, available)) {
    return { ok: false, error: { code: "EXCEEDS_RECEIPT", available, requested: total } };
  }
  return { ok: true, total, unallocated: sub(available, total) };
}

/** Money a receipt still holds on account: its amount minus what has been allocated. */
export function onAccount(receiptAmount: Decimal, allocations: readonly Decimal[]): Decimal {
  return sub(
    receiptAmount,
    allocations.reduce((s, a) => add(s, a), zero())
  );
}
