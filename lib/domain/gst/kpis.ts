/**
 * Dashboard GST figures (P2-T1, moved from lib/services/dashboardService.ts). Pure, Decimal.
 * P2-T6a: "GST credit pending" was removed (the ITC 180-day clock replaces it once the rule is
 * CA-approved); "GST cash blocked" is now netGstOnUnpaidSales (plan item C6).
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
 * invoice with GST. Input to netGstOnUnpaidSales.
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

/**
 * Net GST tied to sales customers haven't paid yet (plan item C6, P2-T6a). Replaces showing all
 * GST on unpaid invoices, which ignored the input GST that offsets it.
 *
 *   net GST          = max(0, gstCollected − gstPaidClaimable)
 *   uncollected share = min(1, gstInUnpaid ÷ gstCollected)     (0 when no GST was charged)
 *   result           = net GST × uncollected share
 *
 * `gstInUnpaid` is gstInUnpaidSales() over the same period's invoices. Not rounded here.
 */
export function netGstOnUnpaidSales(input: {
  gstCollected: MoneyInput;
  gstPaidClaimable: MoneyInput;
  gstInUnpaid: MoneyInput;
}): Decimal {
  if (!isPositive(input.gstCollected)) return zero();
  const net = sub(input.gstCollected, input.gstPaidClaimable);
  if (!isPositive(net)) return zero();
  const share = div(input.gstInUnpaid, input.gstCollected);
  if (!isPositive(share)) return zero();
  return gt(share, 1) ? net : mul(net, share);
}
