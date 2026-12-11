# Dashboard GST and cash-flow figures (as built; P2-T1)

Labels such as "claimable" and "credit pending" are internal names for the formulas below, not an ITC determination.

Code: `lib/domain/gst/kpis.ts`, `lib/domain/cashflow/period.ts` (pure, tested in `tests/unit/gst-kpis.test.ts`). This page describes the **current** behaviour so it can be changed deliberately. P2-T6 replaces several of these (plan items C4–C6), and any GST wording shown to users must follow `docs/domain/compliance-rules.md`.

## GST summary (for the selected period)
```
gstCollected        = Σ GST on sales invoices dated in the period
gstPaidClaimable    = Σ GST on vendor bills + expenses marked "GST eligible"
gstPaidNonClaimable = Σ GST on vendor bills + expenses not marked eligible
netGstPayable       = gstCollected − gstPaidClaimable      (negative = more input than output)
```
**Example:** sales GST ₹180.00; vendor bill GST ₹90.00 (eligible); expenses ₹18.00 (eligible) and ₹10.00 (not) → claimable ₹108.00, non-claimable ₹10.00, net payable **₹72.00**.

## "GST cash blocked" (unpaid sales)
`Σ gst ÷ (base + gst) × outstanding` over unpaid invoices with GST.
**Example:** ₹1,000.00 + ₹180.00 GST, ₹590.00 still owed → 180 ÷ 1,180 × 590 = **₹90.00**. Known to overstate (plan C6); replaced in P2-T6.

## "GST credit pending"
Σ GST on eligible vendor bills that still have money owed.

## Cash flow: actuals vs projections
The period is split at the start of today: before today uses actual payments in and out; from today on uses customer and vendor bills falling due. A period entirely in the past has no projection; one starting today has no actuals. ("Today" here is still server midnight — BACKLOG.)
