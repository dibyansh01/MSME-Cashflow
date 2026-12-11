// Dashboard GST figures. Before P2-T1 this file tested its own copy of the formula; it now
// tests the production code in lib/domain/gst/kpis.ts.
import { describe, it, expect } from "vitest";
import { d } from "@/lib/money";
import { gstInUnpaidSales, netGstOnUnpaidSales, summarizeGst } from "@/lib/domain/gst/kpis";
import { splitAtToday } from "@/lib/domain/cashflow/period";

const f = (v: { toFixed: (n: number) => string }) => v.toFixed(2);

describe("summarizeGst", () => {
  it("claimable, non-claimable and net payable (180 − (90 + 18) = 72)", () => {
    const s = summarizeGst({
      salesGst: [d("180.00")],
      purchases: [
        { gstAmount: d("90.00"), isGstEligible: true },
        { gstAmount: d("10.00"), isGstEligible: false },
        { gstAmount: d("18.00"), isGstEligible: true },
      ],
    });
    expect([
      f(s.gstCollected),
      f(s.gstPaidClaimable),
      f(s.gstPaidNonClaimable),
      f(s.netGstPayable),
    ]).toEqual(["180.00", "108.00", "10.00", "72.00"]);
  });

  it("empty data → all zero", () => {
    const s = summarizeGst({ salesGst: [], purchases: [] });
    expect(f(s.netGstPayable)).toBe("0.00");
    expect(f(s.gstPaidNonClaimable)).toBe("0.00");
  });

  it("null / undefined GST is skipped; eligibility missing counts as not claimable", () => {
    const s = summarizeGst({
      salesGst: [null, "50.00", undefined],
      purchases: [{ gstAmount: null, isGstEligible: true }, { gstAmount: "5.00" }],
    });
    expect(f(s.gstCollected)).toBe("50.00");
    expect(f(s.gstPaidClaimable)).toBe("0.00");
    expect(f(s.gstPaidNonClaimable)).toBe("5.00");
  });

  it("net payable can be negative when input GST exceeds output GST", () => {
    const s = summarizeGst({
      salesGst: [50],
      purchases: [{ gstAmount: 100, isGstEligible: true }],
    });
    expect(f(s.netGstPayable)).toBe("-50.00");
  });

  it("sums exactly (no float drift): 0.1 + 0.2", () => {
    expect(f(summarizeGst({ salesGst: ["0.10", "0.20"], purchases: [] }).gstCollected)).toBe(
      "0.30"
    );
  });
});

describe("gstInUnpaidSales", () => {
  it("GST share of the outstanding amount: 180/1180 × 590 = 90", () => {
    const v = gstInUnpaidSales([
      { invoiceAmount: "1000.00", gstAmount: "180.00", outstandingAmount: "590.00" },
      { invoiceAmount: "500.00", gstAmount: "90.00", outstandingAmount: "0.00" }, // paid
      { invoiceAmount: "500.00", gstAmount: null, outstandingAmount: "500.00" }, // no GST
    ]);
    expect(f(v)).toBe("90.00");
  });

  it("is not rounded inside the formula: 100/1100 × 1000 = 90.9090…", () => {
    const v = gstInUnpaidSales([
      { invoiceAmount: "1000.00", gstAmount: "100.00", outstandingAmount: "1000.00" },
    ]);
    expect(v.toFixed(6)).toBe("90.909091");
  });
});

describe("netGstOnUnpaidSales (C6)", () => {
  const run = (gstCollected: string, gstPaidClaimable: string, gstInUnpaid: string) =>
    f(netGstOnUnpaidSales({ gstCollected, gstPaidClaimable, gstInUnpaid }));

  it("docs example: output 1,800, claimable 1,080, 900 of the GST unpaid → 720 × 50% = 360", () => {
    expect(run("1800.00", "1080.00", "900.00")).toBe("360.00");
  });
  it("more claimable than output → 0 (no negative)", () => {
    expect(run("1000.00", "1200.00", "500.00")).toBe("0.00");
  });
  it("everything collected → 0; nothing collected → all of the net", () => {
    expect(run("1000.00", "400.00", "0.00")).toBe("0.00");
    expect(run("1000.00", "400.00", "1000.00")).toBe("600.00");
  });
  it("no GST charged in the period → 0 (no division by zero)", () => {
    expect(run("0.00", "100.00", "0.00")).toBe("0.00");
  });
  it("share is capped at 100%", () => {
    expect(run("1000.00", "400.00", "1500.00")).toBe("600.00");
  });
  it("not rounded inside: 100 × 1/3", () => {
    expect(
      netGstOnUnpaidSales({
        gstCollected: "300.00",
        gstPaidClaimable: "200.00",
        gstInUnpaid: "100.00",
      }).toFixed(6)
    ).toBe("33.333333");
  });
});

describe("splitAtToday", () => {
  const t = (s: string) => new Date(s);
  const today = t("2026-12-07T00:00:00Z");

  it("period spanning today → past ends 1 ms before today, future starts today", () => {
    const r = splitAtToday(
      { from: t("2026-12-01T00:00:00Z"), to: t("2026-12-31T23:59:59Z") },
      today
    );
    expect(r.past).toEqual({ from: t("2026-12-01T00:00:00Z"), to: t("2026-12-06T23:59:59.999Z") });
    expect(r.future).toEqual({ from: today, to: t("2026-12-31T23:59:59Z") });
  });

  it("entirely past → no future; entirely future → no past", () => {
    expect(
      splitAtToday({ from: t("2026-11-01T00:00:00Z"), to: t("2026-11-30T23:59:59Z") }, today).future
    ).toBeNull();
    const fut = splitAtToday(
      { from: t("2026-12-10T00:00:00Z"), to: t("2026-12-20T00:00:00Z") },
      today
    );
    expect(fut.past).toBeNull();
    expect(fut.future!.from).toEqual(t("2026-12-10T00:00:00Z"));
  });

  it("fully past period keeps its own end", () => {
    const r = splitAtToday(
      { from: t("2026-11-01T00:00:00Z"), to: t("2026-11-30T23:59:59Z") },
      today
    );
    expect(r.past).toEqual({ from: t("2026-11-01T00:00:00Z"), to: t("2026-11-30T23:59:59Z") });
  });

  it("period ending exactly at today's start → past to 1 ms before, future of one instant", () => {
    const r = splitAtToday({ from: t("2026-12-01T00:00:00Z"), to: today }, today);
    expect(r.past!.to).toEqual(t("2026-12-06T23:59:59.999Z"));
    expect(r.future).toEqual({ from: today, to: today });
  });

  it("period that is exactly today → future only", () => {
    const r = splitAtToday({ from: today, to: t("2026-12-07T23:59:59Z") }, today);
    expect(r.past).toBeNull();
    expect(r.future).toEqual({ from: today, to: t("2026-12-07T23:59:59Z") });
  });
});
