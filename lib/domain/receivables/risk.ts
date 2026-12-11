/**
 * Customer risk rating (P2-T1, moved from lib/analytics/customerRisk.ts). Pure.
 *   HIGH   = oldest open invoice > 60 days overdue, or ≥ 2 broken promises
 *   MEDIUM = anything overdue
 *   LOW    = nothing overdue
 * A broken promise = a PROMISED follow-up whose date has passed while the invoice is unpaid.
 * Superseded by customer-level promises (P2-T5) and behaviour metrics (P4-T2).
 */
import { add, isPositive, zero, type Decimal } from "@/lib/money";
import { daysOverdue } from "./aging";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export type RiskInvoice = {
  outstandingAmount: Decimal;
  dueDate: Date;
  followUps: { status: string; nextFollowUpOn: Date | null }[];
};

export type CustomerRisk = {
  totalOutstanding: Decimal;
  oldestDueDays: number;
  brokenPromises: number;
  risk: RiskLevel;
};

export function assessCustomerRisk(invoices: RiskInvoice[], today: Date): CustomerRisk {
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
        fu.nextFollowUpOn &&
        daysOverdue(fu.nextFollowUpOn, today) > 0
      ) {
        brokenPromises++;
      }
    }
  }

  const risk: RiskLevel =
    oldestDueDays > 60 || brokenPromises >= 2 ? "HIGH" : oldestDueDays > 0 ? "MEDIUM" : "LOW";
  return { totalOutstanding, oldestDueDays, brokenPromises, risk };
}
