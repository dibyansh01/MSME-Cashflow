/**
 * Invoice balance from the receivables ledger (P2-T2, ADR 0012, spec D3). Pure.
 *
 *   total        = invoiceAmount + gstAmount
 *   settled      = Σ allocations + Σ adjustments + Σ credit notes
 *   outstanding  = total − settled          (refused if it would go below 0)
 *   paidAmount   = Σ allocations            (cash only; cached on the invoice)
 *   status       = PAID if outstanding = 0, PARTIAL if settled > 0, else UNPAID
 *                  (overdue is computed from dueDate, never stored: ADR 0003)
 *
 * A write-off is an adjustment of type WRITE_OFF; the invoice becomes PAID (nothing
 * left to collect) and the adjustment records why.
 */
import { add, gt, isPositive, isZero, sub, zero, type Decimal } from "@/lib/money";

export type LedgerStatus = "UNPAID" | "PARTIAL" | "PAID";

/** Sums of an invoice's ledger rows. */
export interface LedgerTotals {
  invoiceAmount: Decimal;
  gstAmount: Decimal | null;
  allocated: Decimal;
  adjusted: Decimal;
  credited: Decimal;
}

export interface InvoiceBalance {
  total: Decimal;
  settled: Decimal;
  paidAmount: Decimal;
  outstanding: Decimal;
  status: LedgerStatus;
}

export type BalanceResult =
  | ({ ok: true } & InvoiceBalance)
  | { ok: false; error: "OVER_SETTLED"; total: Decimal; settled: Decimal };

export function invoiceBalance(t: LedgerTotals): BalanceResult {
  const total = add(t.invoiceAmount, t.gstAmount ?? zero());
  const settled = add(add(t.allocated, t.adjusted), t.credited);
  if (gt(settled, total)) return { ok: false, error: "OVER_SETTLED", total, settled };
  const outstanding = sub(total, settled);
  const status: LedgerStatus = isZero(outstanding)
    ? "PAID"
    : isPositive(settled)
      ? "PARTIAL"
      : "UNPAID";
  return { ok: true, total, settled, paidAmount: t.allocated, outstanding, status };
}

export type ApplyResult =
  | ({ ok: true } & InvoiceBalance)
  | {
      ok: false;
      error: "EXCEEDS_OUTSTANDING" | "NOT_POSITIVE" | "MORE_THAN_2_DECIMALS";
      outstanding: Decimal;
    };

/** Which ledger column an entry adds to. */
export type LedgerEntryKind = "allocated" | "adjusted" | "credited";

/**
 * Balance after adding a ledger entry of `amount` (a receipt allocation, an adjustment or a
 * credit note). Refuses zero/negative, more than 2 decimals, and anything that would take the
 * invoice below zero.
 */
export function applyEntry(
  current: LedgerTotals,
  kind: LedgerEntryKind,
  amount: Decimal
): ApplyResult {
  const before = invoiceBalance(current);
  const outstanding = before.ok ? before.outstanding : zero();
  if (!isPositive(amount)) return { ok: false, error: "NOT_POSITIVE", outstanding };
  // Money is stored as DECIMAL(14,2); never let the database round silently.
  if (amount.decimalPlaces() > 2) return { ok: false, error: "MORE_THAN_2_DECIMALS", outstanding };
  const after = invoiceBalance({ ...current, [kind]: add(current[kind], amount) });
  if (!after.ok) return { ok: false, error: "EXCEEDS_OUTSTANDING", outstanding };
  return after;
}

/** Balance after allocating `amount` of a receipt to the invoice. Refuses overpayment. */
export function applyAllocation(current: LedgerTotals, amount: Decimal): ApplyResult {
  return applyEntry(current, "allocated", amount);
}
