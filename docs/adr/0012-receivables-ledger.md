# 0012. Receivables ledger: receipts, allocations, adjustments, credit notes

- **Date:** 2026-12-11
- **Status:** Accepted (owner approved the three decisions below on 2026-12-11)
- **Task:** P2-T2a (P2-T2b adds the screens)

## Context
A customer payment was a `PaymentEntry` tied to exactly one invoice. Real receipts in Indian B2B are messier: one bank transfer settles several invoices, customers pay in advance, deduct TDS, take a cash discount or short-pay, and credit notes reduce what's owed. The plan (Part D3) defines the balance as `total − allocations − adjustments − credit notes`. About 89 places in the app read `Invoice.outstandingAmount`.

## Decision
1. **Ledger tables:** `Receipt` (money in from a customer), `ReceiptAllocation` (part of a receipt applied to one invoice; the rest of a receipt is on account), `Adjustment` (`TDS`, `DISCOUNT`, `SHORT_PAY`, `WRITE_OFF`), `CreditNote`. All amounts `> 0` (CHECK), RLS like every tenant table, deletes of invoices with ledger rows are `RESTRICT`.
2. **Cached balance, ledger is the truth.** `Invoice.paidAmount` (= Σ allocations, cash only), `outstandingAmount` and `status` stay as columns. Every ledger write goes through `lib/services/receiptService.ts`, which locks the invoice row, recomputes the balance **from the ledger sums** (`lib/domain/receivables/ledger.ts`), writes the ledger row(s), updates the cache and writes audit rows, all in one transaction. A test and a runbook query check that the cache matches the ledger.
3. **Write-off = PAID with a `WRITE_OFF` adjustment**, no new status. The adjustment records why; reports on write-offs read adjustments. No tax treatment is implied (bad-debt GST/income-tax rules are not in `compliance-rules.md`).
4. **Customer side only for now.** Vendor payments keep `VendorPayment` + `settlePayment`; the same design follows later (BACKLOG).
5. **Migration of history:** each `PaymentEntry` becomes a `Receipt` with the same id plus one allocation. An amount marked paid when an invoice was entered (with no payment row) becomes an **opening receipt** (`isOpening = true`, dated the invoice date), excluded from collections exactly as before. `PaymentEntry` stays as read-only history for one release (the app role can no longer insert or update it), then is dropped.

### Alternatives Considered
- *Compute outstanding everywhere from the ledger:* always correct, but rewrites ~89 reads, makes every list page aggregate per invoice, and is a much larger, riskier change. Can still be done later behind the same domain function.
- *Allocation with `invoiceId = null` for on-account money (spec D3 wording):* the unallocated part is simply `receipt.amount − Σ allocations`, which needs no special rows and can't drift.
- *A `WRITTEN_OFF` status:* a second enum migration for no difference in cash position.

### Footprint & Maintenance
- No new dependencies. Four tables, one enum, one service, one pure domain module.

## Consequences
- Multi-invoice receipts, advances, TDS/discount/short-pay/write-offs and credit notes become possible. **P2-T2b (done):** one receipt across several invoices (oldest first or typed amounts), money kept on account and applied later (`/receipts`). **P2-T2c (done):** adjustment and credit-note screens on the invoice (`/invoices/[id]/adjust`, Owner/Accounts, permission `receipt:adjust`); reversing a receipt needs a decision (BACKLOG).
- Customer-level balances (customer list, risk) still read invoice outstanding only; money on account is shown on `/receipts`, not netted against what a customer owes (BACKLOG).
- The cache must only ever be written through the receipt service; the static audit guard lists the service as a money writer, and the integration test checks cache = ledger.
- Rolling back after adjustments or credit notes exist is refused (the old version can't represent them); receipts recorded after the deploy are copied back to `PaymentEntry` by the rollback script.
