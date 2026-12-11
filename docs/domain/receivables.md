# Receivables: overdue, aging, risk (P2-T1)

Code: `lib/domain/receivables/aging.ts`, `lib/domain/receivables/risk.ts` (pure, tested in `tests/unit/domain-receivables.test.ts`). ADR 0003: overdue is computed, never stored.

## Overdue
```
today        = India calendar date (todayIST())
daysOverdue  = today − dueDate (calendar days; time of day ignored)
overdue      = outstanding > 0 and daysOverdue > 0
```
Due today is **not** overdue. At 00:01 IST on 7 Dec a bill due 6 Dec is 1 day overdue (before P2-T1 the dashboard used server time, UTC, and showed it as not overdue until 05:30 IST).

## Aging buckets
| Days overdue | Bucket |
|---|---|
| ≤ 0 | CURRENT |
| 1–30 | 0-30 |
| 31–60 | 31-60 |
| 61–90 | 61-90 |
| > 90 | 90+ |

**Example** (today 07 Dec 2026): ₹1,85,000.00 due 12 Oct → 56 days → `31-60`. ₹64,500.00 due 19 Nov → 18 days → `0-30`. ₹92,250.50 due 15 Dec → −8 → `CURRENT` (not in the chart). Bucket totals are summed as `Decimal` and converted for the chart only at the end.

## Customer risk (v0)
- **HIGH:** oldest open invoice more than 60 days overdue, or at least 2 broken promises
- **MEDIUM:** anything overdue
- **LOW:** nothing overdue

A broken promise is a follow-up with status `PROMISED` whose date is **before today** (India date) while the invoice still has money owed. A promise dated today is not broken yet (before P2-T1 it counted as broken from 05:30 IST on the day itself). Paid invoices are ignored.

**Example:** invoices due 07 Oct (₹1, 61 days) → HIGH; due 08 Oct (60 days) → MEDIUM. Thresholds are fixed for now (BACKLOG: make them org settings). Replaced by customer-level promises (P2-T5) and behaviour metrics (P4-T2).
