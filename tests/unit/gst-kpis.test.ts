import { describe, it, expect } from "vitest";
import { Prisma } from "@prisma/client";
import { zero, add, sub, roundHalfUp2, type MoneyInput } from "@/lib/money";

interface GstItem {
  gstAmount: MoneyInput | null;
  isGstEligible?: boolean;
}

export function calculateGstKpiSummary({
  salesInvoices,
  vendorInvoices,
  expenses,
}: {
  salesInvoices: GstItem[];
  vendorInvoices: GstItem[];
  expenses: GstItem[];
}) {
  let gstCollected = zero();
  let gstPaidClaimable = zero();
  let gstPaidNonClaimable = zero();

  for (const inv of salesInvoices) {
    if (inv.gstAmount !== null && inv.gstAmount !== undefined) {
      gstCollected = add(gstCollected, inv.gstAmount);
    }
  }

  for (const inv of vendorInvoices) {
    if (inv.gstAmount !== null && inv.gstAmount !== undefined) {
      if (inv.isGstEligible) {
        gstPaidClaimable = add(gstPaidClaimable, inv.gstAmount);
      } else {
        gstPaidNonClaimable = add(gstPaidNonClaimable, inv.gstAmount);
      }
    }
  }

  for (const exp of expenses) {
    if (exp.gstAmount !== null && exp.gstAmount !== undefined) {
      if (exp.isGstEligible) {
        gstPaidClaimable = add(gstPaidClaimable, exp.gstAmount);
      } else {
        gstPaidNonClaimable = add(gstPaidNonClaimable, exp.gstAmount);
      }
    }
  }

  const netGstPayable = sub(gstCollected, gstPaidClaimable);

  return {
    gstCollected: roundHalfUp2(gstCollected).toNumber(),
    gstPaidClaimable: roundHalfUp2(gstPaidClaimable).toNumber(),
    gstPaidNonClaimable: roundHalfUp2(gstPaidNonClaimable).toNumber(),
    netGstPayable: roundHalfUp2(netGstPayable).toNumber(),
  };
}

describe("GST KPI Calculations (ported from verify-gst-kpis.ts)", () => {
  it("calculates claimable, non-claimable, and net payable accurately with Decimal inputs", () => {
    const summary = calculateGstKpiSummary({
      salesInvoices: [{ gstAmount: new Prisma.Decimal("180.00") }],
      vendorInvoices: [{ gstAmount: new Prisma.Decimal("90.00"), isGstEligible: true }],
      expenses: [
        { gstAmount: new Prisma.Decimal("10.00"), isGstEligible: false },
        { gstAmount: new Prisma.Decimal("18.00"), isGstEligible: true },
      ],
    });

    expect(summary.gstCollected).toBe(180);
    expect(summary.gstPaidClaimable).toBe(108); // 90 + 18
    expect(summary.gstPaidNonClaimable).toBe(10);
    expect(summary.netGstPayable).toBe(72); // 180 - 108
  });

  it("handles empty arrays cleanly", () => {
    const summary = calculateGstKpiSummary({
      salesInvoices: [],
      vendorInvoices: [],
      expenses: [],
    });

    expect(summary.gstCollected).toBe(0);
    expect(summary.gstPaidClaimable).toBe(0);
    expect(summary.gstPaidNonClaimable).toBe(0);
    expect(summary.netGstPayable).toBe(0);
  });

  it("handles null and undefined gstAmount entries without throwing", () => {
    const summary = calculateGstKpiSummary({
      salesInvoices: [{ gstAmount: null }, { gstAmount: "50.00" }],
      vendorInvoices: [{ gstAmount: null, isGstEligible: true }],
      expenses: [{ gstAmount: null, isGstEligible: false }],
    });

    expect(summary.gstCollected).toBe(50);
    expect(summary.gstPaidClaimable).toBe(0);
    expect(summary.gstPaidNonClaimable).toBe(0);
    expect(summary.netGstPayable).toBe(50);
  });

  it("reflects negative net payable when input GST exceeds collected output GST", () => {
    const summary = calculateGstKpiSummary({
      salesInvoices: [{ gstAmount: 50 }],
      vendorInvoices: [{ gstAmount: 100, isGstEligible: true }],
      expenses: [],
    });

    expect(summary.netGstPayable).toBe(-50);
  });
});
