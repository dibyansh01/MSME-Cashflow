# 13-Week Cash Forecast Domain Model

> **Status:** Specification (implemented in Phase 4)

## Model Overview
- **Objective:** Forecast weekly cash balances over a 13-week horizon for Indian MSME owners.
- **Inflows:** Based on customer invoice balances adjusted by customer median payment lag and promise history.
- **Outflows:** Based on vendor invoices ranked by statutory clocks (43B(h), 180-day ITC) and operational commitments (Salary, Rent, EMI, Tax).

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

