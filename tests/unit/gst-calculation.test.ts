import { describe, it, expect } from "vitest";
import { calculateGstAmounts } from "@/lib/domain/gst/calculate";
import { eq, add } from "@/lib/money";

describe("GST Calculation Logic (lib/domain/gst/calculate)", () => {
  it("calculates GST exclusive amounts correctly (1000 + 18%)", () => {
    const result = calculateGstAmounts({
      amountEntered: 1000,
      gstRate: 18,
      isGstInclusive: false,
    });
    expect(result.baseAmount.toFixed(2)).toBe("1000.00");
    expect(result.gstAmount.toFixed(2)).toBe("180.00");
    expect(result.totalAmount.toFixed(2)).toBe("1180.00");
    expect(eq(add(result.baseAmount, result.gstAmount), result.totalAmount)).toBe(true);
  });

  it("calculates GST inclusive amounts correctly (1180 incl 18%)", () => {
    const result = calculateGstAmounts({
      amountEntered: 1180,
      gstRate: 18,
      isGstInclusive: true,
    });
    expect(result.baseAmount.toFixed(2)).toBe("1000.00");
    expect(result.gstAmount.toFixed(2)).toBe("180.00");
    expect(result.totalAmount.toFixed(2)).toBe("1180.00");
    expect(eq(add(result.baseAmount, result.gstAmount), result.totalAmount)).toBe(true);
  });

  it("handles awkward inclusive amount (₹1,234.56 incl 18%) with residual balancing", () => {
    // 1234.56 / 1.18 = 1046.237288... -> round half up to 1046.24
    // tax = 1234.56 - 1046.24 = 188.32
    // base + tax = 1046.24 + 188.32 = 1234.56 exactly
    const result = calculateGstAmounts({
      amountEntered: "1,234.56",
      gstRate: 18,
      isGstInclusive: true,
    });
    expect(result.baseAmount.toFixed(2)).toBe("1046.24");
    expect(result.gstAmount.toFixed(2)).toBe("188.32");
    expect(result.totalAmount.toFixed(2)).toBe("1234.56");
    expect(eq(add(result.baseAmount, result.gstAmount), result.totalAmount)).toBe(true);
  });

  it("handles zero or null GST rate without adding tax", () => {
    const nullRateResult = calculateGstAmounts({
      amountEntered: 1000,
      gstRate: null,
      isGstInclusive: false,
    });
    expect(nullRateResult.baseAmount.toFixed(2)).toBe("1000.00");
    expect(nullRateResult.gstAmount.toFixed(2)).toBe("0.00");
    expect(nullRateResult.totalAmount.toFixed(2)).toBe("1000.00");

    const zeroRateResult = calculateGstAmounts({
      amountEntered: 1000,
      gstRate: 0,
      isGstInclusive: false,
    });
    expect(zeroRateResult.baseAmount.toFixed(2)).toBe("1000.00");
    expect(zeroRateResult.gstAmount.toFixed(2)).toBe("0.00");
    expect(zeroRateResult.totalAmount.toFixed(2)).toBe("1000.00");
  });

  it("handles standard GST tiers (5%, 12%, 18%, 28%)", () => {
    const tiers = [
      { rate: 5, expectedGst: "50.00", expectedTotal: "1050.00" },
      { rate: 12, expectedGst: "120.00", expectedTotal: "1120.00" },
      { rate: 18, expectedGst: "180.00", expectedTotal: "1180.00" },
      { rate: 28, expectedGst: "280.00", expectedTotal: "1280.00" },
    ];

    for (const tier of tiers) {
      const res = calculateGstAmounts({
        amountEntered: 1000,
        gstRate: tier.rate,
        isGstInclusive: false,
      });
      expect(res.gstAmount.toFixed(2)).toBe(tier.expectedGst);
      expect(res.totalAmount.toFixed(2)).toBe(tier.expectedTotal);
      expect(eq(add(res.baseAmount, res.gstAmount), res.totalAmount)).toBe(true);
    }
  });

  it("handles string input and formatted currency strings", () => {
    const result = calculateGstAmounts({
      amountEntered: "₹ 50,000.00",
      gstRate: "18",
      isGstInclusive: false,
    });
    expect(result.baseAmount.toFixed(2)).toBe("50000.00");
    expect(result.gstAmount.toFixed(2)).toBe("9000.00");
    expect(result.totalAmount.toFixed(2)).toBe("59000.00");
  });

  it("handles zero amount entered", () => {
    const result = calculateGstAmounts({
      amountEntered: 0,
      gstRate: 18,
      isGstInclusive: false,
    });
    expect(result.baseAmount.toFixed(2)).toBe("0.00");
    expect(result.gstAmount.toFixed(2)).toBe("0.00");
    expect(result.totalAmount.toFixed(2)).toBe("0.00");
  });
});
