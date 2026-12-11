/**
 * Dashboard GST figures (P2-T1, moved from lib/services/dashboardService.ts). Pure, Decimal.
 * Behaviour is unchanged; several of these metrics are replaced in P2-T6 (plan item C5/C6:
 * ITC 180-day clock, "net cash GST attributable to uncollected invoices").
 *
 *   gstCollected        = Σ GST on sales invoices in the period
 *   gstPaidClaimable    = Σ GST on purchases/expenses marked eligible
 *   gstPaidNonClaimable = Σ GST on purchases/expenses not eligible
 *   netGstPayable       = gstCollected − gstPaidClaimable   (may be negative)
 */
import {
  add,
  div,
  gt,
  isPositive,
  mul,
  sub,
  zero,
  type Decimal,
  type MoneyInput,
} from "@/lib/money";

export type GstInput = { gstAmount: MoneyInput | null | undefined; isGstEligible?: boolean | null };

export type GstSummary = {
  gstCollected: Decimal;
  gstPaidClaimable: Decimal;
  gstPaidNonClaimable: Decimal;
  netGstPayable: Decimal;
};

const present = (v: MoneyInput | null | undefined): v is MoneyInput =>
  v !== null && v !== undefined;

export function summarizeGst(input: {
  salesGst: (MoneyInput | null | undefined)[];
  purchases: GstInput[];
}): GstSummary {
  const gstCollected = input.salesGst.filter(present).reduce<Decimal>((s, g) => add(s, g), zero());
  let gstPaidClaimable = zero();
  let gstPaidNonClaimable = zero();
  for (const p of input.purchases) {
    if (!present(p.gstAmount)) continue;
    if (p.isGstEligible) gstPaidClaimable = add(gstPaidClaimable, p.gstAmount);
    else gstPaidNonClaimable = add(gstPaidNonClaimable, p.gstAmount);
  }
  return {
    gstCollected,
    gstPaidClaimable,
    gstPaidNonClaimable,
    netGstPayable: sub(gstCollected, gstPaidClaimable),
  };
}

/**
 * GST share of money customers still owe: Σ gst / (base + gst) × outstanding, per unpaid
 * invoice with GST. (Dashboard "GST cash blocked"; overstated per plan item C6, fixed in P2-T6.)
 */
export function gstInUnpaidSales(
  invoices: {
    invoiceAmount: MoneyInput;
    gstAmount: MoneyInput | null;
    outstandingAmount: MoneyInput;
  }[]
): Decimal {
  let total = zero();
  for (const inv of invoices) {
    if (!present(inv.gstAmount) || !isPositive(inv.gstAmount) || !isPositive(inv.outstandingAmount))
      continue;
    const gross = add(inv.invoiceAmount, inv.gstAmount);
    if (gt(gross, 0)) total = add(total, mul(div(inv.gstAmount, gross), inv.outstandingAmount));
  }
  return total;
}

/** Σ GST on eligible vendor bills not yet fully paid (dashboard "GST credit pending"). */
export function gstOnUnpaidEligiblePurchases(
  bills: {
    gstAmount: MoneyInput | null;
    isGstEligible: boolean | null;
    outstandingAmount: MoneyInput;
  }[]
): Decimal {
  let total = zero();
  for (const b of bills) {
    if (
      isPositive(b.outstandingAmount) &&
      b.isGstEligible &&
      present(b.gstAmount) &&
      isPositive(b.gstAmount)
    ) {
      total = add(total, b.gstAmount);
    }
  }
  return total;
}
