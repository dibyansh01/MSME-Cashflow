import { describe, it, expect } from "vitest";
import {
  applyAllocation,
  applyEntry,
  invoiceBalance,
  type LedgerTotals,
} from "@/lib/domain/receivables/ledger";
import { d, zero } from "@/lib/money";

// ₹10,000 + 18% GST = ₹11,800
const base = (over: Partial<LedgerTotals> = {}): LedgerTotals => ({
  invoiceAmount: d("10000"),
  gstAmount: d("1800"),
  allocated: zero(),
  adjusted: zero(),
  credited: zero(),
  ...over,
});

describe("invoiceBalance", () => {
  it("nothing received: UNPAID, outstanding = total", () => {
    const r = invoiceBalance(base());
    expect(r.ok && r.outstanding.toFixed(2)).toBe("11800.00");
    expect(r.ok && r.status).toBe("UNPAID");
  });

  it("no GST (null) counts as zero", () => {
    const r = invoiceBalance(base({ gstAmount: null }));
    expect(r.ok && r.total.toFixed(2)).toBe("10000.00");
  });

  it("part payment then credit note", () => {
    // ₹5,000 received, then a ₹1,180 credit note → 11,800 − 6,180 = 5,620
    const r = invoiceBalance(base({ allocated: d("5000"), credited: d("1180") }));
    expect(r.ok && r.outstanding.toFixed(2)).toBe("5620.00");
    expect(r.ok && r.status).toBe("PARTIAL");
    expect(r.ok && r.paidAmount.toFixed(2)).toBe("5000.00"); // cash only
  });

  it("TDS deduction clears a bill", () => {
    // Customer pays 11,700 and deducts ₹100 TDS (amount as entered; no tax rule implied)
    const r = invoiceBalance(base({ allocated: d("11700"), adjusted: d("100") }));
    expect(r.ok && r.outstanding.toFixed(2)).toBe("0.00");
    expect(r.ok && r.status).toBe("PAID");
  });

  it("write-off of the rest makes it PAID", () => {
    const r = invoiceBalance(base({ allocated: d("8000"), adjusted: d("3800") }));
    expect(r.ok && r.status).toBe("PAID");
  });

  it("adjustment alone (no cash) is PARTIAL", () => {
    const r = invoiceBalance(base({ adjusted: d("0.01") }));
    expect(r.ok && r.status).toBe("PARTIAL");
    expect(r.ok && r.outstanding.toFixed(2)).toBe("11799.99");
  });

  it("negative outstanding is flagged, not clamped", () => {
    const r = invoiceBalance(base({ allocated: d("11800"), credited: d("0.01") }));
    expect(r).toMatchObject({ ok: false, error: "OVER_SETTLED" });
  });
});

describe("applyAllocation", () => {
  it("part payment, then the rest to the paisa", () => {
    const first = applyAllocation(base(), d("3333.33"));
    expect(first.ok && first.status).toBe("PARTIAL");
    const second = applyAllocation(base({ allocated: d("3333.33") }), d("8466.67"));
    expect(second.ok && second.outstanding.toFixed(2)).toBe("0.00");
    expect(second.ok && second.status).toBe("PAID");
  });

  it("refuses more than outstanding and reports the outstanding", () => {
    const r = applyAllocation(base({ allocated: d("11000"), adjusted: d("100") }), d("700.01"));
    expect(r).toMatchObject({ ok: false, error: "EXCEEDS_OUTSTANDING" });
    expect(!r.ok && r.outstanding.toFixed(2)).toBe("700.00");
  });

  it("refuses amounts with more than 2 decimals (no silent rounding)", () => {
    expect(applyAllocation(base(), d("10.005"))).toMatchObject({
      ok: false,
      error: "MORE_THAN_2_DECIMALS",
    });
    expect(applyAllocation(base(), d("10.50")).ok).toBe(true);
  });

  it("refuses zero and negative amounts", () => {
    expect(applyAllocation(base(), zero())).toMatchObject({ ok: false, error: "NOT_POSITIVE" });
    expect(applyAllocation(base(), d("-1"))).toMatchObject({ ok: false, error: "NOT_POSITIVE" });
  });

  it("many small allocations sum exactly", () => {
    let t = base({ invoiceAmount: d("1000"), gstAmount: null });
    for (let i = 0; i < 10000; i++) {
      const r = applyAllocation(t, d("0.10"));
      if (!r.ok) throw new Error("refused");
      t = { ...t, allocated: r.paidAmount };
    }
    expect(invoiceBalance(t)).toMatchObject({ ok: true, status: "PAID" });
  });
});

describe("applyEntry (P2-T2c: adjustments and credit notes)", () => {
  it("TDS adjustment lowers outstanding but not paidAmount (cash only)", () => {
    const r = applyEntry(base({ allocated: d("10620") }), "adjusted", d("1180"));
    expect(r.ok && r.outstanding.toFixed(2)).toBe("0.00");
    expect(r.ok && r.status).toBe("PAID");
    expect(r.ok && r.paidAmount.toFixed(2)).toBe("10620.00");
  });

  it("credit note on an unpaid invoice makes it PARTIAL", () => {
    const r = applyEntry(base(), "credited", d("1180"));
    expect(r.ok && r.outstanding.toFixed(2)).toBe("10620.00");
    expect(r.ok && r.status).toBe("PARTIAL");
  });

  it("write-off of the exact rest → PAID; one paisa more is refused with the outstanding", () => {
    const current = base({ allocated: d("5000") });
    expect(applyEntry(current, "adjusted", d("6800")).ok).toBe(true);
    const r = applyEntry(current, "adjusted", d("6800.01"));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe("EXCEEDS_OUTSTANDING");
    expect(!r.ok && r.outstanding.toFixed(2)).toBe("6800.00");
  });

  it("zero, negative and 3 decimals are refused for every kind", () => {
    for (const kind of ["allocated", "adjusted", "credited"] as const) {
      expect(applyEntry(base(), kind, d("0")).ok).toBe(false);
      expect(applyEntry(base(), kind, d("-1")).ok).toBe(false);
      const r = applyEntry(base(), kind, d("1.005"));
      expect(!r.ok && r.error).toBe("MORE_THAN_2_DECIMALS");
    }
  });
});
