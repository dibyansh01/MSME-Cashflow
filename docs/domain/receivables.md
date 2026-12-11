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

## Customer risk (v1, P2-T5b)
- **HIGH:** the oldest open invoice is more than 60 days overdue, **or** the customer owes money, has broken at least 2 promises, and broke at least half of the promises already decided.
- **MEDIUM:** anything overdue.
- **LOW:** nothing overdue.

Which promises count:
- **Logged promises (P2-T5a) due in the last 180 days, or later.**
  - **BROKEN** counts as broken. **KEPT** counts as kept. **OPEN** isn't decided yet and counts as neither.
- **Legacy promises:** follow-ups marked `PROMISED` before P2-T5a.
  - They have no logged promise. One counts as broken when its date is **before today** (India date) but within the last 180 days, and the invoice still has money owed. A date of today is not broken yet.
  - A follow-up that has a logged promise is judged by the promise only, so nothing is counted twice.

```
broken share = broken ÷ (broken + kept)        shown as "2 of 5" on the dashboard
HIGH by promises ⇔ owes > 0  and  broken ≥ 2  and  2 × broken ≥ broken + kept
```

**Example** (no invoice more than 60 days overdue):
- 2 broken and 2 kept → 50% → **HIGH**.
- 2 broken and 3 kept → 40% → not HIGH from promises: MEDIUM if anything is overdue, otherwise LOW.
- 1 broken and 0 kept → 100%, but only one broken → not HIGH.
- 3 broken but owes nothing → LOW.

Overdue examples: invoices due 07 Oct (₹1, 61 days) → HIGH; due 08 Oct (60 days) → MEDIUM.

Thresholds (60 days, 2 broken, 50%, 180 days) are fixed for now (BACKLOG: make them org settings). Behaviour metrics (P4-T2) will replace this rule.

## Customer position (P2-T7a)
Code: `lib/domain/receivables/position.ts` (`customerPosition`). Shown on the customer page and in the customer list.
```
owes      = Σ outstanding on the customer's invoices
onAccount = Σ receipts − Σ their allocations (money received, not applied)
net       = owes − onAccount            (negative = paid ahead)
overLimit = credit limit set and owes > limit   (equal is not over)
```
The limit is compared with **owes**, not net, because money on account may still be refunded or applied elsewhere.

**Example:**
- Two invoices with ₹1,00,000 and ₹50,000 outstanding give owes of ₹1,50,000.
- ₹20,000 on account gives a net of ₹1,30,000.
- With a limit of ₹1,25,000 the customer is **over limit** (1,50,000 > 1,25,000), even though the net is closer to the limit.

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

## One receipt across several invoices; money on account (P2-T2b)
Code: `lib/domain/receivables/allocation.ts` (`suggestAllocation`, `checkAllocation`, `onAccount`); writes: `recordCustomerReceipt` / `allocateReceipt` in `lib/services/receiptService.ts`.

```
on account (per receipt) = receipt amount − Σ its allocations
oldest first             = earliest due date, then earliest invoice date, then id;
                           each invoice gets min(money left, its outstanding)
a split is refused if    a line is ≤ 0 or has > 2 decimals · the same invoice appears twice ·
                         the invoice isn't this customer's · a line > that invoice's outstanding ·
                         the lines together > the money available
```
Outstanding used in these checks comes from the ledger (`invoiceBalance`), after locking the invoices (in id order). Applying money held on account locks the receipt first, then the invoices.

**Worked example.** A customer owes three invoices: A ₹11,800 due 31 Oct, B ₹5,900 due 15 Nov, C ₹2,360 due 15 Dec.
1. They send **₹15,000** by NEFT, applied oldest first → A gets 11,800 (PAID), B gets 3,200 (PARTIAL, 2,700 left), C nothing. On account: 0.
2. Next month they send **₹6,000** in advance, kept on account → no invoice changes; ₹6,000 on account.
3. Applying it oldest first → B gets 2,700 (PAID), C gets 2,360 (PAID); **₹940** stays on account for the next invoice.
4. Typing ₹1,000 for C after step 3 is refused: "Invoice C has only ₹0.00 outstanding" (C is no longer listed as open).

Money on account is **cash collected** (it counts in "Collected" on the dashboard for its date) but it does not reduce any invoice's outstanding until it is applied.

## Adjustments and credit notes (P2-T2c)
Code: `applyEntry` in `lib/domain/receivables/ledger.ts`; writes: `recordAdjustment` / `recordCreditNote` in `lib/services/receiptService.ts`. Permission `receipt:adjust` (Owner, Accounts).

- **Adjustment types:** `TDS` (deducted by the customer), `DISCOUNT` (allowed), `SHORT_PAY` (short payment accepted), `WRITE_OFF` (won't be collected). Each adds to *settled*, not to *paidAmount*: it is not cash and never appears in "Collected".
- **Credit note:** number (unique per company), date, amount as on the document, against one invoice of that customer.
- Same checks as receipts: amount > 0, ≤ 2 decimals, not more than the outstanding from the ledger; date not in the future and not before the invoice date. A write-off needs an explicit confirmation. Credit-note numbers are unique per company, compared case-insensitively.
- The app records amounts for cash planning only. It doesn't work out TDS, GST on credit notes or the tax treatment of write-offs; those rules aren't in `compliance-rules.md`.

**Worked example.** Invoice ₹11,800, customer pays ₹10,620 by NEFT and deducts ₹1,180 TDS. Record the receipt (paid 10,620, outstanding 1,180, PARTIAL), then a TDS adjustment of 1,180 → outstanding 0, **PAID**; *paidAmount* stays 10,620 and "Collected" shows 10,620.

## Promises to pay (P2-T5a)
Code: `lib/domain/receivables/promises.ts` (`evaluatePromises`, `checkPromise`); reads/writes: `lib/services/promiseService.ts`. Kept / broken / open is computed every time, never stored.

```
counts toward a promise = the customer's receipts (not opening receipts) received
                          on or after the day it was made and on or before the promised date
no double counting      = per customer, promises are filled in order of promised date
                          (then date made, then id); each takes what's left of the receipts in its window
KEPT   = counted ≥ promised amount
BROKEN = not kept and the promised date is before today (India date)
OPEN   = not kept yet and the promised date is today or later
```
A promise needs: amount > 0 (≤ 2 decimals), made today or earlier, promised date on or after the day it was made. Any payment from the customer counts, even when the promise names an invoice.

**Worked example.** On 1 Dec the customer promises ₹50,000 by 5 Dec, and on 1 Dec also ₹30,000 by 9 Dec. They pay ₹60,000 on 4 Dec.
1. The 5 Dec promise is filled first: ₹50,000 → **KEPT**.
2. The 9 Dec promise gets the remaining ₹10,000. On 10 Dec it is **BROKEN** (₹10,000 of ₹30,000 received in time). Until 9 Dec it shows **OPEN**.
3. A payment on 10 Dec would not change step 2: late money doesn't count.

Customer risk uses these outcomes (see *Customer risk* above, P2-T5b).
