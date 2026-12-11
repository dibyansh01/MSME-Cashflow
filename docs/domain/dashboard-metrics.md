# Dashboard GST and cash-flow figures (P2-T1; fixed in P2-T6a)

Labels such as "claimable" and "credit pending" are internal names for the formulas below, not an ITC determination.

Code: `lib/domain/gst/kpis.ts`, `lib/domain/cashflow/period.ts` (pure, tested in `tests/unit/gst-kpis.test.ts`). This page describes the **current** behaviour so it can be changed deliberately. P2-T6a applied plan items A2, C4 and C6 (below). The ITC 180-day clock waits for CA approval of rule R6 (P4-T4). Any GST wording shown to users must follow `docs/domain/compliance-rules.md`.

## GST summary (for the selected period)
```
gstCollected        = Σ GST on sales invoices dated in the period
gstPaidClaimable    = Σ GST on vendor bills + expenses marked "GST eligible"
gstPaidNonClaimable = Σ GST on vendor bills + expenses not marked eligible
netGstPayable       = gstCollected − gstPaidClaimable      (shown as "Net GST (estimate)"; below zero when purchase GST marked eligible is higher)
```
**Example:** sales GST ₹180.00; vendor bill GST ₹90.00 (eligible); expenses ₹18.00 (eligible) and ₹10.00 (not) → claimable ₹108.00, non-claimable ₹10.00, net payable **₹72.00**.

## "Net GST on unpaid sales" (plan item C6, P2-T6a)
`netGstOnUnpaidSales` in `lib/domain/gst/kpis.ts`:
```
GST in unpaid sales = Σ gst ÷ (base + gst) × outstanding     over the period's invoices with GST
net GST             = max(0, gstCollected − gstPaidClaimable)
uncollected share   = min(1, GST in unpaid sales ÷ gstCollected)   (0 when no GST was charged)
shown               = net GST × uncollected share              (rounded only for display)
```
**Example:** two invoices in the period, each ₹5,000 + ₹900 GST, so GST on sales is ₹1,800. GST on purchases marked eligible is ₹1,080, so net GST is ₹720. One invoice is unpaid (₹5,900 owed), so GST in unpaid sales is 900 ÷ 5,900 × 5,900 = ₹900, and the share is 900 ÷ 1,800 = 50%. **Shown: ₹360.**

The old figure ("GST cash blocked") showed ₹900. It ignored the input GST that offsets output GST, which overstated the amount.

**Removed:** "GST credit pending" (Σ GST on eligible unpaid vendor bills). Its framing ("unlocked by paying vendors") wasn't accurate. A 180-day ITC clock will replace it once rule R6 in `compliance-rules.md` is CA-approved (P4-T4).

## "Net cash movement" (plan item C4, P2-T6a)
`net cash movement = Σ receipts in the period (not opening) − (Σ expenses + Σ vendor payments in the period)`. It was renamed from "Net Cash Position" because it is not a bank balance. The real cash position (bank balance snapshot plus forecast) arrives in Phase 4.

**Example:** received ₹2,00,000; expenses ₹30,000; vendor payments ₹1,20,000 → **+₹50,000**.

## GST Insights page (plan item A2, P2-T6a)
- The rate-mix donut was removed.
- The "leakage audit" was reduced to one line: **GST not marked eligible** (Σ GST on vendor bills and expenses in the period not marked eligible), with the largest two categories and vendors.
- Its wording no longer says whether GST can legally be claimed.

## Cash flow: actuals vs projections
The period is split at the start of today: before today uses actual payments in and out; from today on uses customer and vendor bills falling due. A period entirely in the past has no projection; one starting today has no actuals. ("Today" here is still server midnight — BACKLOG.)

## Wording (P2-T6a)
The dashboard, the GST Insights page and the README no longer state GST law. The terms "claimable", "ITC", "liability", "blocked credit" and s.17(5) are gone. Labels say "marked eligible", and the estimates say "confirm with your CA". Wording that describes a rule waits until the rule is CA-approved in `compliance-rules.md`.
