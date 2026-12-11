/**
 * Customer risk rating (P2-T1; promises since P2-T5b). Pure.
 *   broken  = logged promises that are BROKEN + legacy broken follow-ups (see below)
 *   kept    = logged promises that are KEPT
 *   broken share = broken ÷ (broken + kept)
 *   HIGH   = oldest open invoice > 60 days overdue,
 *            or the customer owes money, ≥ 2 broken promises and broken share ≥ 50%
 *   MEDIUM = anything overdue
 *   LOW    = nothing overdue
 * Logged promises: the caller passes those due in the last PROMISE_LOOKBACK_DAYS (and later),
 * already evaluated by lib/domain/receivables/promises.ts. OPEN ones don't count either way.
 * Legacy broken follow-up = a PROMISED follow-up with no logged promise (made before P2-T5a),
 * whose date has passed (within PROMISE_LOOKBACK_DAYS) while the invoice is unpaid.
 * Superseded by behaviour metrics (P4-T2).
 */
import { add, isPositive, zero, type Decimal } from "@/lib/money";
import { daysOverdue } from "./aging";
import type { PromiseStatus } from "./promises";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

/** Logged promises due this many days back (or later) count toward risk. */
export const PROMISE_LOOKBACK_DAYS = 180;

export type RiskInvoice = {
  outstandingAmount: Decimal;
  dueDate: Date;
  followUps: { status: string; nextFollowUpOn: Date | null; hasLoggedPromise?: boolean }[];
};

export type CustomerRisk = {
  totalOutstanding: Decimal;
  oldestDueDays: number;
  brokenPromises: number;
  keptPromises: number;
  /** Whole percent of decided promises that were broken; null when none decided yet. */
  brokenPercent: number | null;
  risk: RiskLevel;
};

export function assessCustomerRisk(
  invoices: RiskInvoice[],
  today: Date,
  promises: readonly PromiseStatus[] = []
): CustomerRisk {
  let totalOutstanding = zero();
  let oldestDueDays = 0;
  let brokenPromises = 0;

  for (const inv of invoices) {
    if (!isPositive(inv.outstandingAmount)) continue;
    totalOutstanding = add(totalOutstanding, inv.outstandingAmount);
    oldestDueDays = Math.max(oldestDueDays, daysOverdue(inv.dueDate, today));
    for (const fu of inv.followUps) {
      if (
        fu.status === "PROMISED" &&
        !fu.hasLoggedPromise &&
        fu.nextFollowUpOn &&
        daysOverdue(fu.nextFollowUpOn, today) > 0 &&
        daysOverdue(fu.nextFollowUpOn, today) <= PROMISE_LOOKBACK_DAYS
      ) {
        brokenPromises++;
      }
    }
  }

  let keptPromises = 0;
  for (const s of promises) {
    if (s === "BROKEN") brokenPromises++;
    else if (s === "KEPT") keptPromises++;
  }
  const decided = brokenPromises + keptPromises;
  const brokenPercent = decided === 0 ? null : Math.round((brokenPromises * 100) / decided);
  // Integer comparison (broken ≥ half of decided), no rounding at the 50% edge.
  const breaksPromises =
    isPositive(totalOutstanding) && brokenPromises >= 2 && brokenPromises * 2 >= decided;

  const risk: RiskLevel =
    oldestDueDays > 60 || breaksPromises ? "HIGH" : oldestDueDays > 0 ? "MEDIUM" : "LOW";
  return { totalOutstanding, oldestDueDays, brokenPromises, keptPromises, brokenPercent, risk };
}
