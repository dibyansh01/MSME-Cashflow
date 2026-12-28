/**
 * Insight rules v1 (P4-T6, spec D6). Pure: the caller loads the facts. Rule 4 (legal payment
 * deadlines) is left out until docs/domain/compliance-rules.md is CA-approved.
 *
 *   1 RECEIVABLES_RISING  overdue today > overdue 30 days ago × 1.15 and the rise > threshold
 *                         (default ₹50,000). Overdue on a date = what was still owed that day on
 *                         invoices already past due (invoice − receipts, adjustments and credit
 *                         notes dated on or before it).
 *   2 LATE_PAYER          own history (≥ 3 paid invoices), usually > 15 days late and paying slower,
 *                         and still owes money.
 *   3 BROKEN_PROMISES     ≥ 2 promises broken with a promised date in the last 60 days, still owes.
 *   5 CONCENTRATION       the 3 customers owing most hold > 50% of all money owed (only with ≥ 4
 *                         customers owing; with 3 or fewer it is always true and says nothing).
 *
 *   score    = amount × urgency × confidence (urgency HIGH 3 / MEDIUM 2 / LOW 1; confidence per rule).
 *   shown    = at most MAX_SHOWN, highest score first; one per key (type + subject).
 */
import { add, d, div, gt, mul, sub, zero, type Decimal } from "@/lib/money";
import { addDays, diffDays } from "@/lib/utils/date";
import type { Behaviour } from "@/lib/domain/receivables/behaviour";

export const MAX_SHOWN = 5;
export const RISING_SHARE = "1.15";
export const DEFAULT_RISING_THRESHOLD = "50000";
export const LATE_PAYER_DAYS = 15;
export const BROKEN_WINDOW_DAYS = 60;
export const BROKEN_MIN = 2;
export const CONCENTRATION_SHARE = "0.5";
export const CONCENTRATION_TOP = 3;

export type InsightType = "RECEIVABLES_RISING" | "LATE_PAYER" | "BROKEN_PROMISES" | "CONCENTRATION";
export type Severity = "HIGH" | "MEDIUM" | "LOW";

export type Insight = {
  /** Stable identity for dedupe and the owner's acknowledged / done marks. */
  key: string;
  type: InsightType;
  severity: Severity;
  amount: Decimal;
  /** Customer ids (or invoice ids for RECEIVABLES_RISING) behind it. */
  evidence: string[];
  /** Customer the insight is about, when it is about one. */
  customerId: string | null;
  /** Numbers for the wording (days, counts, percentages, earlier amounts). */
  facts: Record<string, number | string>;
  /** Who should act: OWNER or ACCOUNTS. */
  suggestedOwner: "OWNER" | "ACCOUNTS";
  dueOn: Date;
  score: Decimal;
};

/** One invoice and every settlement against it, with dates. */
export type InvoiceHistory = {
  id: string;
  customerId: string;
  invoiceDate: Date;
  dueDate: Date;
  amount: Decimal;
  settlements: { on: Date; amount: Decimal }[];
};

/** What was still owed on `on` on invoices already past due that day (issued by then). */
export function overdueOn(invoices: readonly InvoiceHistory[], on: Date): { total: Decimal; ids: string[] } {
  let total = zero();
  const ids: string[] = [];
  for (const inv of invoices) {
    if (inv.invoiceDate > on || diffDays(inv.dueDate, on) <= 0) continue;
    let owed = inv.amount;
    for (const s of inv.settlements) if (s.on <= on) owed = sub(owed, s.amount);
    if (gt(owed, 0)) {
      total = add(total, owed);
      ids.push(inv.id);
    }
  }
  return { total, ids };
}

const URGENCY: Record<Severity, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const CONFIDENCE: Record<InsightType, string> = {
  RECEIVABLES_RISING: "1",
  BROKEN_PROMISES: "1",
  LATE_PAYER: "0.8", // a median over a handful of invoices
  CONCENTRATION: "0.6", // a standing risk, not a this-week problem
};

function make(i: Omit<Insight, "score">): Insight {
  return { ...i, score: mul(mul(i.amount, URGENCY[i.severity]), CONFIDENCE[i.type]) };
}

export function buildInsights(input: {
  today: Date;
  /** Every invoice with something owed today or within the last 30 days, with its settlements. */
  invoices: readonly InvoiceHistory[];
  /** What each customer owes today (open invoices). */
  owedByCustomer: ReadonlyMap<string, Decimal>;
  behaviour: ReadonlyMap<string, Behaviour>;
  /** Broken promises (status BROKEN) with their promised dates. */
  brokenPromises: readonly { customerId: string; promisedFor: Date }[];
  risingThreshold?: Decimal;
}): Insight[] {
  const { today } = input;
  const out: Insight[] = [];
  const owes = (id: string) => input.owedByCustomer.get(id) ?? zero();

  // 1. Overdue rising.
  const now = overdueOn(input.invoices, today);
  const before = overdueOn(input.invoices, addDays(today, -30));
  const rise = sub(now.total, before.total);
  const threshold = input.risingThreshold ?? d(DEFAULT_RISING_THRESHOLD);
  if (gt(now.total, mul(before.total, RISING_SHARE)) && gt(rise, threshold)) {
    out.push(
      make({
        key: "RECEIVABLES_RISING",
        type: "RECEIVABLES_RISING",
        severity: gt(rise, mul(threshold, 4)) ? "HIGH" : "MEDIUM",
        amount: rise,
        evidence: now.ids,
        customerId: null,
        facts: { now: now.total.toFixed(2), before: before.total.toFixed(2) },
        suggestedOwner: "OWNER",
        dueOn: addDays(today, 7),
      })
    );
  }

  // 2. Late payer getting later.
  for (const [customerId, b] of input.behaviour) {
    if (b.source !== "CUSTOMER" || b.medianLag <= LATE_PAYER_DAYS || b.trend !== "WORSENING") continue;
    if (!gt(owes(customerId), 0)) continue;
    out.push(
      make({
        key: `LATE_PAYER:${customerId}`,
        type: "LATE_PAYER",
        severity: b.medianLag > 2 * LATE_PAYER_DAYS ? "HIGH" : "MEDIUM",
        amount: owes(customerId),
        evidence: [customerId],
        customerId,
        facts: { medianLag: b.medianLag, samples: b.sampleSize },
        suggestedOwner: "ACCOUNTS",
        dueOn: addDays(today, 7),
      })
    );
  }

  // 3. Promises broken again and again.
  const since = addDays(today, -BROKEN_WINDOW_DAYS);
  const broken = new Map<string, number>();
  for (const p of input.brokenPromises) {
    if (p.promisedFor < since || p.promisedFor >= today) continue;
    broken.set(p.customerId, (broken.get(p.customerId) ?? 0) + 1);
  }
  for (const [customerId, n] of broken) {
    if (n < BROKEN_MIN || !gt(owes(customerId), 0)) continue;
    out.push(
      make({
        key: `BROKEN_PROMISES:${customerId}`,
        type: "BROKEN_PROMISES",
        severity: n >= 3 ? "HIGH" : "MEDIUM",
        amount: owes(customerId),
        evidence: [customerId],
        customerId,
        facts: { broken: n, days: BROKEN_WINDOW_DAYS },
        suggestedOwner: "OWNER",
        dueOn: addDays(today, 2),
      })
    );
  }

  // 5. Too much money with a few customers.
  const owing = [...input.owedByCustomer].filter(([, x]) => gt(x, 0));
  if (owing.length > CONCENTRATION_TOP) {
    const total = owing.reduce((s, [, x]) => add(s, x), zero());
    const top = [...owing].sort((a, b) => (gt(a[1], b[1]) ? -1 : gt(b[1], a[1]) ? 1 : a[0].localeCompare(b[0]))).slice(0, CONCENTRATION_TOP);
    const topTotal = top.reduce((s, [, x]) => add(s, x), zero());
    const share = div(topTotal, total);
    if (gt(share, CONCENTRATION_SHARE)) {
      out.push(
        make({
          key: "CONCENTRATION",
          type: "CONCENTRATION",
          severity: gt(share, "0.75") ? "MEDIUM" : "LOW",
          amount: topTotal,
          evidence: top.map(([id]) => id),
          customerId: null,
          facts: { percent: Math.round(Number(mul(share, 100).toFixed(2))) },
          suggestedOwner: "OWNER",
          dueOn: addDays(today, 30),
        })
      );
    }
  }

  return out;
}

/** Highest score first, one per key, at most `max`; ties by key so the order never flips. */
export function rankInsights(insights: readonly Insight[], max = MAX_SHOWN): Insight[] {
  const byKey = new Map<string, Insight>();
  for (const i of insights) {
    const cur = byKey.get(i.key);
    if (!cur || gt(i.score, cur.score)) byKey.set(i.key, i);
  }
  return [...byKey.values()]
    .sort((a, b) => (gt(a.score, b.score) ? -1 : gt(b.score, a.score) ? 1 : a.key.localeCompare(b.key)))
    .slice(0, max);
}
