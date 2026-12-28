/**
 * Commitment due dates (P4-T1). Pure. A commitment stores its first due date and frequency;
 * every later due date is worked out here, never stored.
 *
 *   ONCE       firstDueOn only
 *   WEEKLY     firstDueOn + 7k days
 *   MONTHLY    the firstDueOn day of each month, k months on; in a shorter month, its last day.
 *   QUARTERLY  as MONTHLY, every 3 months
 *   YEARLY     as MONTHLY, every 12 months (29 Feb → 28 Feb in other years)
 *
 * Month steps always count from firstDueOn, so a 31st never drifts: 31 Jan → 28 Feb → 31 Mar.
 * Nothing is due after endsOn (inclusive). All dates are calendar dates at 00:00 UTC.
 *
 * Worked example: rent ₹50,000 monthly from 31-01-2027 → 31 Jan, 28 Feb, 31 Mar, 30 Apr 2027.
 */
import { add, mul, zero, type Decimal } from "@/lib/money";
import { addDays, diffDays } from "@/lib/utils/date";

export type Frequency = "ONCE" | "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY";

export type CommitmentSchedule = {
  frequency: Frequency;
  firstDueOn: Date;
  endsOn: Date | null;
};

const MONTHS: Partial<Record<Frequency, number>> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };

const utc = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d));
const daysIn = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

/** The date `months` months after `first`, on the same day or the month's last day. */
export function addMonthsClamped(first: Date, months: number): Date {
  const total = first.getUTCFullYear() * 12 + first.getUTCMonth() + months;
  const y = Math.floor(total / 12);
  const m0 = total - y * 12;
  return utc(y, m0, Math.min(first.getUTCDate(), daysIn(y, m0)));
}

/** Due dates from `from` to `to`, both inclusive, oldest first. */
export function dueDatesBetween(c: CommitmentSchedule, from: Date, to: Date): Date[] {
  const last = c.endsOn && c.endsOn < to ? c.endsOn : to;
  if (last < from || c.firstDueOn > last) return [];
  const out: Date[] = [];
  if (c.frequency === "ONCE") {
    if (c.firstDueOn >= from) out.push(c.firstDueOn);
    return out;
  }
  if (c.frequency === "WEEKLY") {
    // Start at the first occurrence on or after `from` without walking from firstDueOn.
    let k = Math.max(0, Math.ceil(diffDays(c.firstDueOn, from) / 7));
    for (let dt = addDays(c.firstDueOn, 7 * k); dt <= last; dt = addDays(c.firstDueOn, 7 * ++k)) out.push(dt);
    return out;
  }
  const step = MONTHS[c.frequency]!;
  const monthsApart =
    (from.getUTCFullYear() - c.firstDueOn.getUTCFullYear()) * 12 + (from.getUTCMonth() - c.firstDueOn.getUTCMonth());
  let k = Math.max(0, Math.floor(monthsApart / step) - 1);
  for (let dt = addMonthsClamped(c.firstDueOn, k * step); dt <= last; dt = addMonthsClamped(c.firstDueOn, ++k * step)) {
    if (dt >= from) out.push(dt);
  }
  return out;
}

/** The next due date on or after `today`, or null when it has ended. */
export function nextDueOn(c: CommitmentSchedule, today: Date): Date | null {
  if (c.endsOn && c.endsOn < today) return null;
  // Not started yet (even years away): the first due date is the next one.
  if (c.firstDueOn >= today) return c.firstDueOn;
  // Started: within 13 months every repeating frequency (yearly included) falls due again.
  return dueDatesBetween(c, today, addMonthsClamped(today, 13))[0] ?? null;
}

export type CommitmentCheck =
  | { ok: true }
  | { ok: false; error: "ENDS_BEFORE_START" | "AMOUNT_NOT_POSITIVE" | "LABEL_REQUIRED" | "LABEL_TOO_LONG" };

/** Rules for a commitment as entered (the database enforces the same). */
export function checkCommitment(c: CommitmentSchedule & { label: string; amountPositive: boolean }): CommitmentCheck {
  const label = c.label.trim();
  if (!label) return { ok: false, error: "LABEL_REQUIRED" };
  if (label.length > 100) return { ok: false, error: "LABEL_TOO_LONG" };
  if (!c.amountPositive) return { ok: false, error: "AMOUNT_NOT_POSITIVE" };
  if (c.endsOn && c.endsOn < c.firstDueOn) return { ok: false, error: "ENDS_BEFORE_START" };
  return { ok: true };
}

/** Days in the forecast horizon: 13 weeks, today included (today … today + 90). */
export const HORIZON_DAYS = 91;

/**
 * What active commitments add up to between two dates (both inclusive): the total, the number of
 * payments, and how many commitments fall due at least once. Stopped ones are left out.
 * Worked example: rent ₹50,000 monthly from 31-01-2027, from 28-12-2026 to 28-03-2027 →
 * 31 Jan and 28 Feb: ₹1,00,000.00, 2 payments, 1 commitment.
 */
export function commitmentsDue(
  commitments: readonly (CommitmentSchedule & { amount: Decimal; active: boolean })[],
  from: Date,
  to: Date
): { total: Decimal; payments: number; commitments: number } {
  let total = zero();
  let payments = 0;
  let count = 0;
  for (const c of commitments) {
    if (!c.active) continue;
    const n = dueDatesBetween(c, from, to).length;
    if (!n) continue;
    payments += n;
    count++;
    total = add(total, mul(c.amount, n));
  }
  return { total, payments, commitments: count };
}
