# Settling a payment against a bill (P1-T6)

Used by **Record payment received** (customer invoice) and **Pay vendor** (vendor bill). Code: `lib/domain/settlement.ts` (pure, unit-tested in `tests/unit/settlement.test.ts`). Interim rule until the receipt/allocation ledger (P2-T2) replaces it.

```
total        = invoiceAmount + gstAmount
newPaid      = paid so far + this payment
               (paid so far = the bill's stored paidAmount: any amount marked
                paid when the bill was created + every payment since)
outstanding  = total − newPaid        → refused if it would go below zero
status       = PAID if outstanding = 0, PARTIAL if newPaid > 0, else UNPAID
```

All amounts are `Decimal` (`lib/money.ts`); no rounding happens here because inputs are already 2-decimal rupees.

## Worked example
Invoice ₹1,00,000.00 + GST ₹18,000.00 = **₹1,18,000.00**.

| Step | Payment | Paid so far | Outstanding | Status |
|---|---:|---:|---:|---|
| 1 | ₹50,000.00 | ₹50,000.00 | ₹68,000.00 | PARTIAL |
| 2 | ₹68,000.01 | — | — | **refused**: "exceeds outstanding ₹68,000.00", nothing saved |
| 3 | ₹68,000.00 | ₹1,18,000.00 | ₹0.00 | PAID |

## Bill created as part-paid
Invoice ₹1,000.00 entered with ₹400.00 already paid (no payment row exists for it). Paid so far = ₹400.00. A payment of ₹700.00 is **refused** (outstanding ₹600.00); ₹600.00 makes it PAID with paidAmount ₹1,000.00. Before P1-T6's review fix, the opening ₹400.00 was ignored and ₹700.00 was accepted.

## Concurrency
The server locks the bill row (`SELECT … FOR UPDATE`) and re-reads its payments inside the same transaction before applying this rule. Two people recording ₹60,000 on the step-1 invoice at the same moment: the first succeeds (outstanding ₹8,000), the second waits, then is refused.
