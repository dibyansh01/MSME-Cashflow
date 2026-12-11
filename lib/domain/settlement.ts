/**
 * Settling a vendor payment against a bill (P1-T6). Pure; used by `addVendorPayment`.
 * Customer receipts use the receivables ledger instead (`lib/domain/receivables/ledger.ts`,
 * P2-T2a); vendor payments move to the same design later (BACKLOG).
 *
 *   total        = invoiceAmount + gstAmount
 *   newPaid      = paidSoFar + amount    (paidSoFar = the bill's stored paidAmount,
 *                                         which includes any amount marked paid at creation)
 *   outstanding  = total − newPaid          (refused if negative)
 *   status       = PAID if outstanding = 0, PARTIAL if newPaid > 0, else UNPAID
 */
import { add, gt, isPositive, isZero, sub, zero, type Decimal } from "@/lib/money";

export type SettlementStatus = "UNPAID" | "PARTIAL" | "PAID";

export type SettlementResult =
  | { ok: true; newTotalPaid: Decimal; newOutstanding: Decimal; newStatus: SettlementStatus }
  | { ok: false; error: "EXCEEDS_OUTSTANDING"; outstanding: Decimal };

export function settlePayment(input: {
  invoiceAmount: Decimal;
  gstAmount: Decimal | null;
  /** The bill's stored `paidAmount` (opening amount at creation + every payment since). */
  paidSoFar: Decimal;
  amount: Decimal;
}): SettlementResult {
  const total = add(input.invoiceAmount, input.gstAmount ?? zero());
  const paidSoFar = input.paidSoFar;
  const newTotalPaid = add(paidSoFar, input.amount);
  if (gt(newTotalPaid, total)) {
    return { ok: false, error: "EXCEEDS_OUTSTANDING", outstanding: sub(total, paidSoFar) };
  }
  const newOutstanding = sub(total, newTotalPaid);
  const newStatus: SettlementStatus = isZero(newOutstanding)
    ? "PAID"
    : isPositive(newTotalPaid)
      ? "PARTIAL"
      : "UNPAID";
  return { ok: true, newTotalPaid, newOutstanding, newStatus };
}
