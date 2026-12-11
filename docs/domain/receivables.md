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

## Invoice balance from the ledger (P2-T2a, ADR 0012)
Code: `lib/domain/receivables/ledger.ts` (`invoiceBalance`, `applyAllocation`); writes: `lib/services/receiptService.ts`.

```
total        = invoiceAmount + gstAmount
settled      = Σ allocations + Σ adjustments + Σ credit notes
outstanding  = total − settled            (a receipt that would make it negative is refused)
paidAmount   = Σ allocations              (cash only)
status       = PAID if outstanding = 0, PARTIAL if settled > 0, else UNPAID
```

**Worked example.** Invoice ₹10,000 + 18% GST = **₹11,800**.
1. Customer pays ₹5,000 → paid 5,000, outstanding 6,800, PARTIAL.
2. Credit note ₹1,180 → settled 6,180, outstanding **5,620**, PARTIAL (paidAmount stays 5,000).
3. Customer pays ₹5,520 in cash, and a ₹100 TDS adjustment is recorded (amount as entered) → settled 5,000 + 1,180 + 5,520 + 100 = 11,800, outstanding 0, **PAID**.
4. Trying to record ₹0.01 more is refused: "Payment exceeds outstanding balance. Outstanding is ₹0.00".

**Write-off:** an adjustment of type `WRITE_OFF` for the rest; the invoice becomes PAID and the adjustment shows why. No tax treatment is implied.

**Opening receipts:** an amount entered as "already paid" when the invoice is created is stored as a receipt with `isOpening = true`, dated the invoice date. It settles the invoice but is not counted in "Collected" on the dashboard (it wasn't collected in the period shown).
