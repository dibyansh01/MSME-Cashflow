/**
 * Customer payment behaviour (P4-T2, spec D4a). Pure. Feeds the forecast's expected receipt
 * dates (D4b) and the insights (D6).
 *
 *   sample      = an invoice fully settled by receipts, last receipt within LOOKBACK_DAYS of today.
 *                 Left out: invoices with a write-off (not paying behaviour) and invoices with any
 *                 opening amount (paid before the app, no real date).
 *   lag         = date of the last receipt applied to it − due date, in days (negative = early).
 *   medianLag   = median of the customer's lags, rounded up to a whole day (on an even count, the
 *                 later of the two middles' average: forecasts lean late, never early).
 *   p80Lag      = 80th percentile, nearest rank: the ⌈0.8·n⌉-th smallest lag.
 *   source      = CUSTOMER when the customer has ≥ MIN_SAMPLES lags; else SEGMENT (all lags of
 *                 customers with the same segment, ≥ MIN_SAMPLES); else ORG for a customer with no
 *                 segment (all lags in the company, ≥ MIN_SAMPLES); else DEFAULT (+15 / +30 days).
 *   trend       = median of the 3 latest lags vs median of the 6 before them: WORSENING when later by
 *                 more than TREND_DAYS, IMPROVING when earlier by more, else STEADY; UNKNOWN with
 *                 fewer than 3 + 3 lags.
 *   reliability = kept ÷ (kept + broken) promises (as evaluated in promises.ts), with the count;
 *                 null when none decided. The forecast trusts promised dates only at ≥ 60% over ≥ 3.
 *
 * Worked example (customer, lags 10, −2, 25, 5, 40 days; 2 promises kept, 1 broken):
 * sorted −2, 5, 10, 25, 40 → median 10, P80 = 4th = 25; reliability 67% over 3 → promises trusted.
 */
import { diffDays } from "@/lib/utils/date";

export const LOOKBACK_DAYS = 365;
export const MIN_SAMPLES = 3;
export const DEFAULT_MEDIAN_LAG = 15;
export const DEFAULT_P80_LAG = 30;
export const TREND_DAYS = 7;
export const RELIABLE_SHARE = 0.6;
export const RELIABLE_MIN_DECIDED = 3;

export type SettledInvoice = {
  customerId: string;
  dueDate: Date;
  /** Date of the last receipt applied to it. */
  settledOn: Date;
};

export type LagSource = "CUSTOMER" | "SEGMENT" | "ORG" | "DEFAULT";
export type Trend = "WORSENING" | "IMPROVING" | "STEADY" | "UNKNOWN";

export type Behaviour = {
  customerId: string;
  /** The customer's own settled invoices in the lookback (shown in the UI). */
  sampleSize: number;
  medianLag: number;
  p80Lag: number;
  source: LagSource;
  trend: Trend;
  promises: { kept: number; broken: number; reliability: number | null; trusted: boolean };
};

/** Median rounded up to a whole day; sorted ascending input; empty → null. */
export function medianDays(sorted: readonly number[]): number | null {
  const n = sorted.length;
  if (!n) return null;
  return n % 2 ? sorted[(n - 1) / 2] : Math.ceil((sorted[n / 2 - 1] + sorted[n / 2]) / 2) || 0; // no -0
}

/** Nearest-rank percentile (0 < p ≤ 1); sorted ascending input; empty → null. */
export function percentileDays(sorted: readonly number[], p: number): number | null {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length))) - 1];
}

/** Plain words for a lag: "on the due date", "10 days late", "1 day early". */
export function lagLabel(days: number): string {
  if (days === 0) return "on the due date";
  const n = Math.abs(days);
  return `${n} day${n === 1 ? "" : "s"} ${days > 0 ? "late" : "early"}`;
}

const asc = (xs: number[]) => [...xs].sort((a, b) => a - b);

function trendOf(byDate: readonly { lag: number; on: Date; due: Date }[]): Trend {
  // Latest settled first; one lump receipt often settles several invoices on a day: later due first, then
  // the larger lag, so the result never depends on row order.
  const latestFirst = [...byDate]
    .sort(
      (a, b) =>
        b.on.getTime() - a.on.getTime() || b.due.getTime() - a.due.getTime() || b.lag - a.lag
    )
    .map((x) => x.lag);
  const recent = latestFirst.slice(0, 3);
  const before = latestFirst.slice(3, 9);
  if (recent.length < 3 || before.length < 3) return "UNKNOWN";
  const diff = medianDays(asc(recent))! - medianDays(asc(before))!;
  return diff > TREND_DAYS ? "WORSENING" : diff < -TREND_DAYS ? "IMPROVING" : "STEADY";
}

export function customerBehaviour(input: {
  today: Date;
  settled: readonly SettledInvoice[];
  customers: readonly { id: string; segment: string | null }[];
  /** Decided promises per customer (OPEN ones don't count). */
  promises?: ReadonlyMap<string, { kept: number; broken: number }>;
}): Map<string, Behaviour> {
  const lags = new Map<string, { lag: number; on: Date; due: Date }[]>();
  for (const s of input.settled) {
    const age = diffDays(s.settledOn, input.today);
    if (age < 0 || age > LOOKBACK_DAYS) continue;
    const list = lags.get(s.customerId) ?? [];
    list.push({ lag: diffDays(s.dueDate, s.settledOn), on: s.settledOn, due: s.dueDate });
    lags.set(s.customerId, list);
  }
  const segmentOf = new Map(
    input.customers.map((c) => [c.id, c.segment?.trim().toLowerCase().replace(/\s+/g, " ") || null])
  );
  const bySegment = new Map<string, number[]>();
  const all: number[] = [];
  for (const [id, list] of lags) {
    const seg = segmentOf.get(id);
    for (const x of list) {
      all.push(x.lag);
      if (seg) {
        const pool = bySegment.get(seg);
        if (pool) pool.push(x.lag);
        else bySegment.set(seg, [x.lag]);
      }
    }
  }
  const pooled = (xs: number[] | undefined) => (xs && xs.length >= MIN_SAMPLES ? asc(xs) : null);
  const segmentSorted = new Map([...bySegment].map(([k, xs]) => [k, pooled(xs)]));
  const orgSorted = pooled(all);

  const out = new Map<string, Behaviour>();
  for (const c of input.customers) {
    const own = lags.get(c.id) ?? [];
    const seg = segmentOf.get(c.id) ?? null;
    let source: LagSource;
    let sorted: number[] | null;
    if (own.length >= MIN_SAMPLES) [source, sorted] = ["CUSTOMER", asc(own.map((x) => x.lag))];
    else if (seg && segmentSorted.get(seg)) [source, sorted] = ["SEGMENT", segmentSorted.get(seg)!];
    else if (!seg && orgSorted) [source, sorted] = ["ORG", orgSorted];
    else [source, sorted] = ["DEFAULT", null];

    const p = input.promises?.get(c.id) ?? { kept: 0, broken: 0 };
    const decided = p.kept + p.broken;
    const reliability = decided ? p.kept / decided : null;
    out.set(c.id, {
      customerId: c.id,
      sampleSize: own.length,
      medianLag: sorted ? medianDays(sorted)! : DEFAULT_MEDIAN_LAG,
      // The conservative lag is never earlier than the median one.
      p80Lag: sorted
        ? Math.max(percentileDays(sorted, 0.8)!, medianDays(sorted)!)
        : DEFAULT_P80_LAG,
      source,
      trend: trendOf(own),
      promises: {
        kept: p.kept,
        broken: p.broken,
        reliability,
        trusted:
          reliability !== null && decided >= RELIABLE_MIN_DECIDED && reliability >= RELIABLE_SHARE,
      },
    });
  }
  return out;
}
