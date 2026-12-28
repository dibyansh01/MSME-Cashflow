import { describe, expect, it } from "vitest";
import {
  customerBehaviour,
  DEFAULT_MEDIAN_LAG,
  DEFAULT_P80_LAG,
  lagLabel,
  medianDays,
  percentileDays,
  type SettledInvoice,
} from "@/lib/domain/receivables/behaviour";
import { addDays, parseDateOnly } from "@/lib/utils/date";

const today = parseDateOnly("2026-12-28")!;
/** A settled invoice paid `lag` days after its due date, settled `ago` days before today. */
const paid = (customerId: string, lag: number, ago = 30): SettledInvoice => {
  const settledOn = addDays(today, -ago);
  return { customerId, dueDate: addDays(settledOn, -lag), settledOn };
};

describe("median and percentile", () => {
  it("median rounds up on an even count; nearest-rank P80", () => {
    expect(medianDays([])).toBeNull();
    expect(medianDays([-2, 5, 10, 25, 40])).toBe(10);
    expect(medianDays([2, 5])).toBe(4); // 3.5 → 4 (later)
    expect(medianDays([-5, -2])).toBe(-3); // -3.5 → -3 (later)
    expect(percentileDays([-2, 5, 10, 25, 40], 0.8)).toBe(25);
    expect(percentileDays([1, 2, 3], 0.8)).toBe(3);
    expect(percentileDays([7], 0.8)).toBe(7);
  });
});

describe("customer behaviour", () => {
  it("worked example: own samples, median 10, P80 25, promises trusted at 67% over 3", () => {
    const b = customerBehaviour({
      today,
      settled: [10, -2, 25, 5, 40].map((l) => paid("A", l)),
      customers: [{ id: "A", segment: null }],
      promises: new Map([["A", { kept: 2, broken: 1 }]]),
    }).get("A")!;
    expect(b).toMatchObject({ sampleSize: 5, medianLag: 10, p80Lag: 25, source: "CUSTOMER" });
    expect(b.promises).toEqual({ kept: 2, broken: 1, reliability: 2 / 3, trusted: true });
  });

  it("fallbacks: segment (≥ 3 lags), org for no segment, else default; own sample size still shown", () => {
    const m = customerBehaviour({
      today,
      settled: [paid("S1", 20), paid("S2", 30), paid("S2", 40), paid("N1", 1), paid("N2", 3), paid("X", 99)],
      customers: [
        { id: "S1", segment: "Distributor" },
        { id: "S2", segment: " distributor " },
        { id: "N1", segment: null },
        { id: "N2", segment: null },
        { id: "NEW", segment: null },
        { id: "X", segment: "Retail" },
      ],
    });
    expect(m.get("S1")).toMatchObject({ source: "SEGMENT", medianLag: 30, p80Lag: 40, sampleSize: 1 });
    // No segment: the whole company's lags (1, 3, 20, 30, 40, 99).
    expect(m.get("NEW")).toMatchObject({ source: "ORG", medianLag: 25, p80Lag: 40, sampleSize: 0 });
    // Retail has 1 lag only: default.
    expect(m.get("X")).toMatchObject({ source: "DEFAULT", medianLag: DEFAULT_MEDIAN_LAG, p80Lag: DEFAULT_P80_LAG, sampleSize: 1 });
  });

  it("only the last 12 months count; promises untrusted below 3 decided or 60%", () => {
    const m = customerBehaviour({
      today,
      settled: [paid("A", 50, 400), paid("A", 1), paid("A", 2), paid("A", 3)],
      customers: [{ id: "A", segment: null }, { id: "B", segment: null }, { id: "C", segment: null }],
      promises: new Map([
        ["B", { kept: 2, broken: 0 }],
        ["C", { kept: 3, broken: 3 }],
      ]),
    });
    expect(m.get("A")).toMatchObject({ sampleSize: 3, medianLag: 2 });
    expect(m.get("B")!.promises).toMatchObject({ reliability: 1, trusted: false });
    expect(m.get("C")!.promises).toMatchObject({ reliability: 0.5, trusted: false });
    expect(m.get("A")!.promises).toEqual({ kept: 0, broken: 0, reliability: null, trusted: false });
  });

  it("trend: 3 latest vs 6 before", () => {
    const older = [0, 2, 4, 1, 3, 5].map((l, i) => paid("W", l, 200 - i));
    const worse = customerBehaviour({
      today,
      settled: [...older, ...[20, 25, 30].map((l, i) => paid("W", l, 10 + i))],
      customers: [{ id: "W", segment: null }],
    }).get("W")!;
    expect(worse.trend).toBe("WORSENING");
    const steady = customerBehaviour({
      today,
      settled: [...older, ...[3, 4, 9].map((l, i) => paid("W", l, 10 + i))],
      customers: [{ id: "W", segment: null }],
    }).get("W")!;
    expect(steady.trend).toBe("STEADY");
    expect(
      customerBehaviour({ today, settled: [1, 2, 3, 4, 5].map((l) => paid("W", l)), customers: [{ id: "W", segment: null }] }).get("W")!
        .trend
    ).toBe("UNKNOWN");
  });
});

describe("trend and lookback edges", () => {
  const W = [{ id: "W", segment: null }];
  const trendOf = (settled: SettledInvoice[]) => customerBehaviour({ today, settled, customers: W }).get("W")!.trend;
  const older = [0, 2, 4, 1, 3, 5].map((l, i) => paid("W", l, 200 - i)); // median 3
  const recent = (l: number) => [0, 1, 2].map((i) => paid("W", l, 10 + i));
  it("exactly 7 days later is steady, 8 is worsening; earlier is improving", () => {
    expect(trendOf([...older, ...recent(10)])).toBe("STEADY");
    expect(trendOf([...older, ...recent(11)])).toBe("WORSENING");
    expect(trendOf([...older, ...recent(-4)])).toBe("STEADY");
    expect(trendOf([...older, ...recent(-5)])).toBe("IMPROVING");
  });
  it("invoices settled on one day: same trend whatever the row order", () => {
    const sameDay = [0, 0, 0, 30, 30, 30, 30, 30, 30].map((l) => paid("W", l, 10));
    expect(trendOf(sameDay)).toBe("IMPROVING"); // later due (smaller lag) counts as later
    expect(trendOf([...sameDay].reverse())).toBe("IMPROVING");
  });
  it("settled 365 days ago counts, 366 does not; no minus zero", () => {
    const b = (ago: number) =>
      customerBehaviour({ today, settled: [paid("W", 1, ago), paid("W", 1), paid("W", 1)], customers: W }).get("W")!;
    expect(b(365).sampleSize).toBe(3);
    expect(b(366).sampleSize).toBe(2);
    expect(Object.is(medianDays([-1, 0]), 0)).toBe(true);
  });
});

describe("lag in words", () => {
  it("late, early, on the day; singular", () => {
    expect([lagLabel(10), lagLabel(1), lagLabel(0), lagLabel(-1), lagLabel(-3)]).toEqual([
      "10 days late",
      "1 day late",
      "on the due date",
      "1 day early",
      "3 days early",
    ]);
  });
});
