/**
 * Overdue and aging (P2-T1). Pure. ADR 0003: overdue is computed from the due date and
 * the India calendar date, never stored. Callers pass `today` (use `todayIST()`).
 */
import { isPositive, type MoneyInput } from "@/lib/money";
import { diffDays } from "@/lib/utils/date";

export type AgingBucket = "CURRENT" | "0-30" | "31-60" | "61-90" | "90+";

/** The calendar date of a stored due date (DB dates are written as 00:00 UTC). */
function calendarDate(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** Days past the due date: positive = overdue, 0 = due today, negative = days until due. */
export function daysOverdue(dueDate: Date, today: Date): number {
  return diffDays(calendarDate(dueDate), today);
}

/** A bill is overdue when money is still owed and the due date is before today. */
export function isOverdue(bill: { outstanding: MoneyInput; dueDate: Date }, today: Date): boolean {
  return isPositive(bill.outstanding) && daysOverdue(bill.dueDate, today) > 0;
}

export function agingBucket(days: number): AgingBucket {
  if (days <= 0) return "CURRENT";
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "90+";
}
