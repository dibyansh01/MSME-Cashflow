import { describe, it, expect } from "vitest";
import { settlePayment } from "@/lib/domain/settlement";
import { add, d, zero } from "@/lib/money";

const s = (inv: string, gst: string | null, existing: string[], amount: string) =>
  settlePayment({
    invoiceAmount: d(inv),
    gstAmount: gst === null ? null : d(gst),
    paidSoFar: existing.reduce((acc, p) => add(acc, d(p)), zero()),
    amount: d(amount),
  });

describe("settlePayment (shared by customer receipts and vendor payments)", () => {
  it("full payment of a GST invoice → PAID, zero outstanding", () => {
    // total = 1000.00 + 180.00 = 1180.00; paid 1180.00 → outstanding 0
    const r = s("1000.00", "180.00", [], "1180.00");
    expect(r.ok && r.newStatus).toBe("PAID");
    expect(r.ok && r.newOutstanding.toFixed(2)).toBe("0.00");
    expect(r.ok && r.newTotalPaid.toFixed(2)).toBe("1180.00");
  });

  it("part payment → PARTIAL with exact remainder", () => {
    // 1180.00 − 500.50 = 679.50
    const r = s("1000.00", "180.00", [], "500.50");
    expect(r.ok && r.newStatus).toBe("PARTIAL");
    expect(r.ok && r.newOutstanding.toFixed(2)).toBe("679.50");
  });

  it("second part payment that clears the bill → PAID", () => {
    // 500.50 + 679.50 = 1180.00
    const r = s("1000.00", "180.00", ["500.50"], "679.50");
    expect(r.ok && r.newStatus).toBe("PAID");
  });

  it("refuses overpayment and reports what is still outstanding", () => {
    // outstanding before = 1180.00 − 1000.00 = 180.00; paying 180.01 exceeds it
    const r = s("1000.00", "180.00", ["1000.00"], "180.01");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.outstanding.toFixed(2)).toBe("180.00");
  });

  it("treats missing GST as zero", () => {
    const r = s("250.00", null, [], "250.00");
    expect(r.ok && r.newStatus).toBe("PAID");
  });

  it("a one-paisa payment is PARTIAL, not UNPAID", () => {
    const r = s("100.00", "0.00", [], "0.01");
    expect(r.ok && r.newStatus).toBe("PARTIAL");
    expect(r.ok && r.newOutstanding.toFixed(2)).toBe("99.99");
  });

  it("many small payments sum exactly (no float drift)", () => {
    // 1000 × 0.10 = 100.00 exactly
    const existing = Array.from({ length: 999 }, () => "0.10");
    const r = s("100.00", null, existing, "0.10");
    expect(r.ok && r.newStatus).toBe("PAID");
    expect(r.ok && r.newOutstanding.toFixed(2)).toBe("0.00");
  });

  it("refuses any payment on an already-paid bill", () => {
    const r = s("100.00", null, ["100.00"], "0.01");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.outstanding.toFixed(2)).toBe("0.00");
  });

  // Regression (P1-T6 cross-review): a bill created with an opening "already paid" amount has
  // no payment row; settlement must start from the stored paidAmount, not Σ payment rows.
  it("counts an amount marked paid at creation: total 1000, opening 400, paying 700 is refused", () => {
    const r = s("1000.00", null, ["400.00"], "700.00");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.outstanding.toFixed(2)).toBe("600.00");
  });

  it("after an opening 400 of 1000, paying 600 → PAID with paidAmount 1000", () => {
    const r = s("1000.00", null, ["400.00"], "600.00");
    expect(r.ok && r.newStatus).toBe("PAID");
    expect(r.ok && r.newTotalPaid.toFixed(2)).toBe("1000.00");
  });
});
