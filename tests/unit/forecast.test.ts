import { describe, expect, it } from "vitest";
import {
  applyPromises,
  buildForecast,
  expectedReceiptDate,
  forecastAssumptions,
  netOnAccount,
  type OpenInvoice,
} from "@/lib/domain/cashflow/forecast";
import type { Behaviour } from "@/lib/domain/receivables/behaviour";
import { d, formatINR } from "@/lib/money";
import { formatDateOnly, parseDateOnly } from "@/lib/utils/date";

const D = (s: string) => parseDateOnly(s)!;
const iso = (x: Date) => x.toISOString().slice(0, 10);
const today = D("2026-12-30"); // a Wednesday
const behaviour = (
  customerId: string,
  medianLag: number,
  p80Lag: number,
  trusted: boolean
): Behaviour => ({
  customerId,
  sampleSize: 5,
  medianLag,
  p80Lag,
  source: "CUSTOMER",
  trend: "STEADY",
  promises: { kept: trusted ? 3 : 0, broken: 0, reliability: trusted ? 1 : null, trusted },
});
const monthly = (first: string, amount: string, active = true) => ({
  frequency: "MONTHLY" as const,
  firstDueOn: D(first),
  endsOn: null,
  amount: d(amount),
  active,
});

describe("expected receipt date (D4b)", () => {
  it("not overdue: due + lag, never before today; overdue: at least 7 days out", () => {
    expect(iso(expectedReceiptDate(D("2027-01-10"), today, 10))).toBe("2027-01-20");
    expect(iso(expectedReceiptDate(D("2027-01-02"), today, -10))).toBe("2026-12-30"); // early payer, clamped to today
    expect(iso(expectedReceiptDate(D("2026-12-30"), today, 0))).toBe("2026-12-30"); // due today
    expect(iso(expectedReceiptDate(D("2026-12-20"), today, 10))).toBe("2027-01-06"); // 10 overdue → 7 days out
    expect(iso(expectedReceiptDate(D("2026-12-20"), today, 25))).toBe("2027-01-14"); // 25 − 10 = 15 days out
    expect(iso(expectedReceiptDate(D("2026-12-29"), today, 30))).toBe("2027-01-28"); // 1 overdue → 29 days out
  });
});

describe("promises over invoices", () => {
  const inv = (id: string, due: string, amount: string): OpenInvoice => ({
    id,
    customerId: "A",
    dueDate: D(due),
    outstanding: d(amount),
  });
  it("named invoice first, then oldest due first; more than owed covers only what is owed", () => {
    const invoices = [
      inv("new", "2027-01-20", "100"),
      inv("old", "2026-11-01", "50"),
      inv("mid", "2026-12-01", "70"),
    ];
    const r = applyPromises(invoices, [
      { customerId: "A", invoiceId: "new", promisedFor: D("2027-01-05"), remaining: d("130") },
      { customerId: "A", invoiceId: null, promisedFor: D("2027-01-02"), remaining: d("60") },
      { customerId: "A", invoiceId: null, promisedFor: D("2027-01-09"), remaining: d("999") },
    ]);
    expect(r.pieces.map((p) => [p.invoiceId, iso(p.on), p.amount.toFixed(2)])).toEqual([
      ["old", "2027-01-02", "50.00"], // earliest promise, unnamed → oldest due
      ["mid", "2027-01-02", "10.00"],
      ["new", "2027-01-05", "100.00"], // named invoice, then the rest (30) to the oldest left
      ["mid", "2027-01-05", "30.00"],
      ["mid", "2027-01-09", "30.00"], // nothing else left: the extra 969 is ignored
    ]);
    expect([...r.left.values()].every((x) => x.isZero())).toBe(true);
  });
});

describe("13-week forecast (golden example)", () => {
  const f = buildForecast({
    today,
    cash: { total: d("100000"), asOf: D("2026-12-29"), stale: false },
    invoices: [
      { id: "A1", customerId: "A", dueDate: D("2026-12-20"), outstanding: d("50000") },
      { id: "A2", customerId: "A", dueDate: D("2027-01-10"), outstanding: d("30000") },
      { id: "B1", customerId: "B", dueDate: D("2027-03-15"), outstanding: d("40000") },
      { id: "PAID", customerId: "B", dueDate: D("2027-01-01"), outstanding: d("0") },
    ],
    promises: [
      { customerId: "A", invoiceId: "A2", promisedFor: D("2027-01-02"), remaining: d("20000") },
      { customerId: "B", invoiceId: null, promisedFor: D("2027-01-05"), remaining: d("5000") }, // B not trusted
      { customerId: "A", invoiceId: null, promisedFor: D("2026-12-29"), remaining: d("9999") }, // past: not open
    ],
    behaviour: new Map([["A", behaviour("A", 10, 25, true)]]), // B has none: +15 / +30
    bills: [
      { id: "V1", vendorId: "X", dueDate: D("2026-12-15"), outstanding: d("60000") },
      { id: "V2", vendorId: "X", dueDate: D("2027-01-12"), outstanding: d("25000") },
    ],
    commitments: [
      monthly("2027-01-01", "30000"), // salary: 1 Jan, 1 Feb, 1 Mar
      monthly("2026-12-28", "10000"), // rent: 28 Dec is before today (taken as paid); 28 Jan, 28 Feb, 28 Mar
      monthly("2027-01-05", "99999", false), // stopped
    ],
    safety: d("20000"),
  });
  const col = (
    k:
      | "receipts"
      | "receiptsConservative"
      | "payments"
      | "commitments"
      | "closing"
      | "closingConservative"
  ) => f.weeks.map((w) => Number(w[k].toFixed(0)) / 1000);

  it("weeks run Monday to Sunday from the week of today", () => {
    expect(f.weeks).toHaveLength(13);
    expect([formatDateOnly(f.weeks[0].start), formatDateOnly(f.weeks[0].end)]).toEqual([
      "28 Dec 2026",
      "03 Jan 2027",
    ]);
    expect(iso(f.weeks[12].end)).toBe("2027-03-28");
  });

  it("receipts, payments, commitments and closing balances by week (₹ thousand)", () => {
    expect(col("receipts")).toEqual([20, 50, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(col("receiptsConservative")).toEqual([0, 0, 50, 0, 0, 30, 0, 0, 0, 0, 0, 0, 0]);
    expect(col("payments")).toEqual([60, 0, 25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(col("commitments")).toEqual([30, 0, 0, 0, 10, 30, 0, 0, 10, 30, 0, 0, 10]);
    expect(col("closing")).toEqual([30, 80, 55, 65, 55, 25, 25, 25, 15, -15, -15, -15, -25]);
    expect(col("closingConservative")).toEqual([
      10, 10, 35, 35, 25, 25, 25, 25, 15, -15, -15, -15, -25,
    ]);
  });

  it("shortfall below the safety balance, after-horizon amounts and promise counts", () => {
    expect(f.shortfall).toMatchObject({ weekIndex: 8 });
    expect([formatINR(f.shortfall!.amount), formatINR(f.shortfall!.worst)]).toEqual([
      "₹5,000.00",
      "₹45,000.00",
    ]);
    expect(f.shortfallConservative).toMatchObject({ weekIndex: 0 });
    expect(formatINR(f.shortfallConservative!.amount)).toBe("₹10,000.00");
    expect([
      formatINR(f.afterHorizon.receipts),
      formatINR(f.afterHorizon.receiptsConservative),
      formatINR(f.afterHorizon.payments),
    ]).toEqual(["₹40,000.00", "₹40,000.00", "₹0.00"]);
    expect([f.promisesUsedFor, f.promisesIgnoredFor]).toEqual([1, 1]);
    expect(formatINR(f.opening)).toBe("₹1,00,000.00");
  });
});

describe("empty and edge inputs", () => {
  it("no bank balance and nothing else: flat ₹0, no shortfall at the default safety of 0", () => {
    const f = buildForecast({
      today,
      cash: null,
      invoices: [],
      promises: [],
      behaviour: new Map(),
      bills: [],
      commitments: [],
    });
    expect(f.openingAsOf).toBeNull();
    expect(f.weeks.every((w) => w.closing.isZero() && w.closingConservative.isZero())).toBe(true);
    expect(f.shortfall).toBeNull();
  });
  it("a Monday today starts its own week; bills beyond 13 weeks go after; overdraft opening is a shortfall", () => {
    const monday = D("2027-01-04");
    const f = buildForecast({
      today: monday,
      cash: { total: d("-1"), asOf: monday, stale: true },
      invoices: [],
      promises: [],
      behaviour: new Map(),
      bills: [{ id: "V", vendorId: "X", dueDate: D("2027-04-05"), outstanding: d("700.50") }],
      commitments: [],
    });
    expect(iso(f.weeks[0].start)).toBe("2027-01-04");
    expect(formatINR(f.afterHorizon.payments)).toBe("₹700.50");
    expect(f.openingStale).toBe(true);
    expect(f.shortfall).toMatchObject({ weekIndex: 0 });
    expect(formatINR(f.shortfall!.amount)).toBe("₹1.00");
  });
});

describe("assumptions shown with the forecast", () => {
  const fmt = { money: (x: Parameters<typeof formatINR>[0]) => formatINR(x), date: formatDateOnly };
  const base = { today, invoices: [], promises: [], behaviour: new Map(), commitments: [] };
  it("no balance; stale balance; promises; amounts after 13 weeks", () => {
    const none = forecastAssumptions(buildForecast({ ...base, cash: null, bills: [] }), fmt);
    expect(none[0]).toMatch(/No bank balance entered/);
    expect(none.join(" ")).not.toMatch(/after these 13 weeks|Promised dates/);
    const stale = forecastAssumptions(
      buildForecast({
        ...base,
        cash: { total: d("5000"), asOf: D("2026-12-18"), stale: true },
        bills: [{ id: "V", vendorId: "X", dueDate: D("2027-06-01"), outstanding: d("10") }],
      }),
      fmt
    );
    expect(stale[0]).toBe(
      "Starts from cash ₹5,000.00 as on 18 Dec 2026 (12 days old: money received or paid since then is missing, so update the balance)."
    );
    expect(stale.at(-1)).toBe("Expected after these 13 weeks, not shown: ₹0.00 in, ₹10.00 of bills out.");
  });
});

describe("review follow-ups", () => {
  const inv = (id: string, customerId: string, due: string, amount: string): OpenInvoice => ({
    id,
    customerId,
    dueDate: D(due),
    outstanding: d(amount),
  });
  const weekOfAmount = (f: ReturnType<typeof buildForecast>, k: "receipts" | "receiptsConservative" | "payments" | "commitments") =>
    f.weeks.map((w, i) => [i, w[k].toFixed(0)] as const).filter(([, x]) => x !== "0");
  const none = { promises: [], behaviour: new Map(), bills: [], commitments: [] };

  it("money on account is set against invoices oldest due first, not forecast again", () => {
    const n = netOnAccount([inv("new", "A", "2027-02-01", "100"), inv("old", "A", "2027-01-01", "30")], d("50"));
    expect(n.invoices.map((i) => [i.id, i.outstanding.toFixed(2)])).toEqual([["new", "80.00"]]);
    expect(n.used.toFixed(2)).toBe("50.00");
    expect(netOnAccount([inv("x", "A", "2027-01-01", "10")], d("25")).used.toFixed(2)).toBe("10.00");
    const f = buildForecast({
      today,
      cash: null,
      ...none,
      invoices: [inv("a", "A", "2027-01-10", "1000"), inv("b", "B", "2027-01-10", "500")],
      onAccount: new Map([["A", d("1000")]]),
    });
    expect(f.weeks.reduce((t, w) => t.add(w.receipts), d(0)).toFixed(2)).toBe("500.00");
    expect(f.onAccountUsed.toFixed(2)).toBe("1000.00");
    expect(f.lagSources).toEqual({ CUSTOMER: 0, SEGMENT: 0, ORG: 0, DEFAULT: 1 }); // A owes nothing left
  });

  it("careful line never gets promised money earlier than the expected line", () => {
    const f = buildForecast({
      today,
      cash: null,
      ...none,
      invoices: [inv("a", "A", "2027-01-01", "100")],
      behaviour: new Map([["A", behaviour("A", 0, 3, true)]]), // slow case 04-01 (week 2)
      promises: [{ customerId: "A", invoiceId: "a", promisedFor: D("2027-02-15"), remaining: d("100") }], // week 8
    });
    expect(weekOfAmount(f, "receipts")).toEqual([[7, "100"]]);
    expect(weekOfAmount(f, "receiptsConservative")).toEqual([[7, "100"]]);
  });

  it("a promise naming an invoice no longer open is not moved to other invoices", () => {
    const r = applyPromises(
      [inv("open", "A", "2027-01-01", "100")],
      [{ customerId: "A", invoiceId: "paid", promisedFor: D("2027-01-02"), remaining: d("100") }]
    );
    expect(r.pieces).toEqual([]);
  });

  it("commitments since the bank balance date land in week 1; one due today counts once", () => {
    const salary = { frequency: "MONTHLY" as const, firstDueOn: D("2026-12-29"), endsOn: null, amount: d("30000"), active: true };
    const f = (asOf: string | null) =>
      buildForecast({
        today,
        ...none,
        commitments: [salary],
        invoices: [],
        cash: asOf ? { total: d("0"), asOf: D(asOf), stale: false } : null,
      });
    expect(weekOfAmount(f("2026-12-27"), "commitments")[0]).toEqual([0, "30000"]); // 29 Dec, after the 27 Dec balance
    expect(weekOfAmount(f("2026-12-29"), "commitments")[0]).toEqual([4, "30000"]); // 29 Dec is in the balance; next 29 Jan
    expect(weekOfAmount(f(null), "commitments")[0]).toEqual([4, "30000"]); // no balance: from today
    const dueToday = buildForecast({ today, ...none, invoices: [], cash: null, commitments: [{ ...salary, firstDueOn: today, frequency: "ONCE" as const }] });
    expect(weekOfAmount(dueToday, "commitments")).toEqual([[0, "30000"]]);
  });

  it("last day of week 13 is in; the day after is not", () => {
    const f = buildForecast({
      today,
      cash: null,
      ...none,
      invoices: [],
      bills: [
        { id: "in", vendorId: "X", dueDate: D("2027-03-28"), outstanding: d("1") },
        { id: "out", vendorId: "X", dueDate: D("2027-03-29"), outstanding: d("2") },
      ],
    });
    expect(weekOfAmount(f, "payments")).toEqual([[12, "1"]]);
    expect(f.afterHorizon.payments.toFixed(0)).toBe("2");
  });
});
