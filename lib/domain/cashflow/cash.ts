/**
 * Cash today (P4-T1). Pure.
 *
 *   per account  = its latest entry (latest asOf; on the same date, the latest entered)
 *   cash today   = Σ per-account balances (overdrafts are negative)
 *   asOf         = the oldest of those dates (the figure is only as fresh as its stalest part)
 *   stale        = asOf more than STALE_AFTER_DAYS days before today (the forecast warns, D4c)
 *
 * Worked example on 28-12-2026: HDFC ₹4,20,000.00 on 27-12 (entered after ₹4,00,000.00 the same
 * day → the later one counts), SBI CC −₹1,50,000.00 on 18-12. Cash today ₹2,70,000.00 as on
 * 18-12-2026, 10 days old → stale.
 */
import { add, zero, type Decimal } from "@/lib/money";
import { diffDays } from "@/lib/utils/date";

export const STALE_AFTER_DAYS = 7;

export type BalanceEntry = {
  id: string;
  accountLabel: string;
  asOf: Date;
  balance: Decimal;
  createdAt: Date;
};

export type CashPosition = {
  total: Decimal;
  asOf: Date;
  ageDays: number;
  stale: boolean;
  accounts: { accountLabel: string; balance: Decimal; asOf: Date; entryId: string }[];
};

/** Account labels compare without case or extra spaces ("HDFC  current" = "hdfc current"). */
export const accountKey = (label: string) => label.trim().toLowerCase().replace(/\s+/g, " ");

/** Null when no balance has been entered. Entries dated after `today` are ignored. */
export function cashPosition(entries: readonly BalanceEntry[], today: Date): CashPosition | null {
  const latest = new Map<string, BalanceEntry>();
  for (const e of entries) {
    if (e.asOf > today) continue;
    const k = accountKey(e.accountLabel);
    const cur = latest.get(k);
    if (!cur || e.asOf > cur.asOf || (e.asOf.getTime() === cur.asOf.getTime() && e.createdAt > cur.createdAt)) latest.set(k, e);
  }
  if (!latest.size) return null;
  const accounts = [...latest.values()]
    .map((e) => ({ accountLabel: e.accountLabel.trim(), balance: e.balance, asOf: e.asOf, entryId: e.id }))
    .sort((a, b) => a.accountLabel.localeCompare(b.accountLabel));
  const asOf = new Date(Math.min(...accounts.map((a) => a.asOf.getTime())));
  const ageDays = diffDays(asOf, today);
  return {
    total: accounts.reduce((t, a) => add(t, a.balance), zero()),
    asOf,
    ageDays,
    stale: ageDays > STALE_AFTER_DAYS,
    accounts,
  };
}
