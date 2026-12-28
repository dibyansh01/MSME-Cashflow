# 13-Week Cash Forecast Domain Model

> **Status:** v1 implemented 2026-12-28 (P4-T1 inputs, P4-T2 behaviour, P4-T3 forecast). Legal clocks (D5) and the owner's per-bill pay dates are not in yet.

## Model Overview
- **Objective:** Forecast weekly cash balances over a 13-week horizon for Indian MSME owners.
- **Inflows:** Based on customer invoice balances adjusted by customer median payment lag and promise history.
- **Outflows:** Vendor bills on their due dates and commitments (salary, rent, EMI, tax payments). Ranking by legal clocks (43B(h), 180-day ITC) comes once the rules are CA-approved.

## Inputs built in P4-T1 (2026-12-28)

### Cash today (`lib/domain/cashflow/cash.ts`)
- Each bank account's **latest entry** counts (latest date; on the same date, the one entered last). Account names match without case or extra spaces.
- **Cash today** = the sum of those balances. An overdraft / cash-credit balance is entered as "overdrawn" and counts as minus.
- **As on** = the oldest of those dates. **Stale** when older than 7 days: the forecast must warn (D4c). Entries dated after today are ignored.
- A correction must have the same or a later date than the wrong entry (or the wrong entry is removed). A closed or mistyped account is removed as a whole (all its entries, one audit row).
- Worked example on 28-12-2026: HDFC ₹4,00,000.00 and later the same day ₹4,20,000.00 on 27-12 (the later one counts); SBI CC overdrawn ₹1,50,000.00 on 18-12. Cash today = 4,20,000.00 − 1,50,000.00 = **₹2,70,000.00 as on 18-12-2026**, 10 days old → stale.

### Commitments (`lib/domain/cashflow/commitments.ts`)
- Due dates are worked out from the first due date and frequency: once, weekly (+7 days), monthly, quarterly (every 3 months), yearly.
- Monthly-type dates keep the first date's day; in a shorter month they fall on its last day, and they never drift: rent from 31-01-2027 → 31 Jan, 28 Feb, 31 Mar, 30 Apr. A yearly 29 Feb falls on 28 Feb in other years.
- Nothing is due after the last date (inclusive); a stopped commitment is left out.
- **Horizon** = 13 weeks, today included: today … today + 90 days (`commitmentsDue`, both ends inclusive). Stopped commitments are left out.
- Worked example: rent ₹50,000 monthly from 31-01-2027 over 13 weeks from 28-12-2026 (to 28-03-2027) → 31 Jan, 28 Feb = ₹1,00,000.00, 2 payments from 1 commitment.

## Customer payment behaviour, D4a (P4-T2, 2026-12-28)
`lib/domain/receivables/behaviour.ts` (pure), loaded by `lib/services/behaviourService.ts`.
- **Sample** = an invoice fully settled (nothing outstanding) whose **last** receipt is within the last 365 days. Left out: invoices with a write-off (not paying behaviour), with any opening amount (paid before the app, no real date), and still-owed invoices.
- **Lag** = last receipt date − due date, in days (minus = paid early). An invoice closed by a credit note or discount after a small receipt counts at that receipt's date (spec: last allocation), so it can look early.
- **Median lag** = middle lag; on an even count the average of the two middles, **rounded up** (lean late, never early). **Slow-case (P80) lag** = the ⌈0.8·n⌉-th smallest lag, never below the median.
- **Fallbacks** (need ≥ 3 lags): the customer's own → all customers in the **same segment** (segment names match ignoring case and extra spaces) → for a customer with **no segment**, all the company's customers → **default** +15 days (slow case +30).
- **Trend** = median of the 3 latest lags vs the 6 before them (several settled on one day: later due date counts as later): more than 7 days later → *paying slower*; more than 7 days earlier → *paying faster*; else steady; unknown with fewer than 3 + 3.
- **Promise reliability** = kept ÷ (kept + broken) over the last 180 days (as in `promises.ts`); the forecast relies on promised dates only at **≥ 60% over ≥ 3** decided promises.
- **Worked example:** invoices due 50, 40, 60, 30, 80 days ago, last paid 40, 42, 35, 25, 40 days ago → lags 10, −2, 25, 5, 40. Sorted −2, 5, 10, 25, 40 → median **10 days late**, P80 = 4th = **25 days late**. Promises 2 kept, 1 broken → 67% over 3 → trusted. A second Distributor customer with one invoice paid 5 days late uses the Distributor pool −2, 5, 5, 10, 25, 40 → median ⌈(5+10)/2⌉ = **8**, P80 = 5th = **25**.
- **Computed on demand**, not stored: the plan's derived table refreshed by a job waits for the scheduler (P4-T8) and is only needed if this gets slow (one query per input for the whole company).


## Forecast v1, D4b–D4e (P4-T3, 2026-12-28)
`lib/domain/cashflow/forecast.ts` (pure), loaded by `lib/services/forecastService.ts`, shown on `/forecast`.
- **Weeks:** 13 weeks of Monday–Sunday; week 1 holds today (IST).
- **Opening:** cash today (P4-T1); ₹0 with a warning when no balance is entered; warns when stale.
- **Money on account** (received, not applied) is already in the bank: it is set against the customer's open invoices oldest due first, and only the rest is forecast.
- **Receipts (expected line):**
  1. When the customer's promises are trusted (≥ 60% kept over ≥ 3 decided), their **open** promises' remaining amounts land on the promised dates: first on the invoice the promise names, then on the customer's invoices oldest due first. A promise for more than is owed only covers what is owed. A promise naming an invoice that is no longer open is not used.
  2. The rest of each invoice: not overdue → max(today, due + median lag); overdue → today + max(median lag − days overdue, 7).
- **Receipts (careful line):** the slow-case (P80) lag; a promised amount lands on the later of its promise date and its slow-case date (never earlier than the expected line).
- **Vendor bills:** on the due date; overdue ones today. (D4d "protect deadlines" needs the CA-approved clocks; per-bill pay dates come with P4-T5.)
- **Commitments:** due dates from the day after the bank balance date (today when there is none) to the last day of week 13: anything due since the balance is not in it yet, so it is in week 1. Stopped ones left out. (`/cash` totals "next 13 weeks" as today + 90 days; the forecast ends on week 13's Sunday, so the two can differ by a few days.)
- Only **week-end** balances are checked (not dips inside a week); an overdraft limit is not counted (below ₹0 = using the limit).
- **Closing** = opening + receipts − bills − commitments, carried week to week. **Shortfall:** the first week whose closing is below the safety balance (₹0 for now): amount = safety − closing that week; **worst** = the largest gap in the 13 weeks. Amounts expected after week 13 are listed apart.
- **Worked example** (golden test `tests/unit/forecast.test.ts`; amounts in ₹ thousand). Today Wed 30-12-2026, weeks from Mon 28-12. Cash 100. Safety 20.
  - Customer A (median 10, slow 25, promises trusted): A1 50 due 20-12 (10 days overdue) → expected 30-12 + max(10−10, 7) = 06-01 (week 2); careful + max(25−10, 7) = 14-01 (week 3). A2 30 due 10-01 with a promise of 20 by 02-01 → 20 on 02-01 (week 1), rest 10 on 20-01 (week 4); careful 30 on 04-02 (week 6).
  - Customer B (no history: +15 / +30): B1 40 due 15-03 → 30-03, after week 13 (ends 28-03). B's promise of 5 is not relied on.
  - Bills: 60 overdue → this week; 25 due 12-01 → week 3. Salary 30 monthly from 01-01 → weeks 1, 6, 10. Rent 10 monthly from 28-12 → 28-12 is before the balance date 29-12 (already paid); 28-01, 28-02, 28-03 → weeks 5, 9, 13.
  - Expected closing: 30, 80, 55, 65, 55, 25, 25, 25, **15**, −15, −15, −15, −25 → short in week 9 (22-02) by 5; worst 45.
  - Careful closing (A2's promised 20 waits for its slow case 04-02, week 6): **10**, 10, 35, 35, 25, 25, 25, 25, 15, −15, −15, −15, −25 → short in week 1 by 10.
- **Not yet:** backtest against "everyone pays on the due date" (needs real history from a pilot: BACKLOG); safety balance as a company setting (BACKLOG); new sales.
