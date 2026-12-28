# Target Data Model & ER Architecture

> **Derived from `docs/DEVELOPMENT_PLAN.md` Part B3 & ADR 0002.**

## Precision & Monetary Columns Standard (P1-T2)
All financial columns in PostgreSQL are typed as `DECIMAL(14,2)` to guarantee zero floating-point accumulation bias and exact paisa reconciliation across high volume transactions:
- **`Invoice`**: `invoiceAmount`, `gstAmount`, `paidAmount`, `outstandingAmount`
- **`PaymentEntry`**: `amount`
- **`Expense`**: `amount`, `gstAmount`
- **`VendorInvoice`**: `invoiceAmount`, `gstAmount`, `paidAmount`, `outstandingAmount`
- **`VendorPayment`**: `amount`

## Core Entities
1. **Organization (P1-T3):** Multi-tenant root entity (`id`, `name`, `gstin`, `timezone`, `createdAt`).
2. **Membership (P1-T3):** User-to-organization join table with role assignment. Unique compound key on `[organizationId, userId]`. Since P1-T5 `role` is the PostgreSQL enum `Role` (`OWNER`, `ACCOUNTS`, `SALES`, `COLLECTOR`, `VIEWER`); permissions per role live in `lib/auth/permissions.ts`.
   - `User.mustChangePassword` (P1-T7c): set when an Owner creates the account with a temporary password; only Change password works until it is cleared. `User.passwordChangedAt` (P1-T7c): sessions signed in before it are ended at the next 5-minute re-check.
   - `User.role` is **deprecated** (nullable since P1-T5, unused by the app) and will be dropped in a later release.
3. **Customer:** B2B buyers. Since P2-T4a: `gstin` (normalised, format + check character validated), `creditLimit` Decimal(14,2) ≥ 0 (shown only, not enforced), `segment` (free text). Assigned collector arrives with P2-T4b. Scoped by `organizationId`.
4. **Vendor:** Suppliers. Since P2-T4a: `gstin`, `udyamNumber` (UDYAM-XX-00-0000000), `msmeCategory` enum `MsmeCategory` (MICRO/SMALL/MEDIUM/NONE/UNKNOWN, default UNKNOWN), `hasWrittenAgreement` (nullable = not recorded), `agreedCreditDays` (0–365). Data only: no payment-deadline rule uses them until compliance rules R1–R3 are CA-approved. `coveredBy43Bh` (plan C12) deliberately not added yet. Scoped by `organizationId`.
5. **Invoice:** Sales invoices with `Decimal(14,2)` money amounts. `status` is the enum `PaymentStatus` (`UNPAID`/`PARTIAL`/`PAID`, same on `VendorInvoice`); overdue is computed from `dueDate`, never stored (ADR 0003). Scoped by `organizationId`.
6. **Receivables ledger (P2-T2a, ADR 0012):**
   - **Receipt:** money received from a customer (`customerId`, `amount`, `receivedOn`, `method`, `reference`, `notes`, `isOpening`). `isOpening` = amount already paid when the invoice was entered; not a collection.
   - **ReceiptAllocation:** part of a receipt applied to one invoice (`receiptId`, `invoiceId`, `amount`). Unallocated rest of a receipt = on account.
   - **Adjustment:** non-cash reduction (`type` enum `AdjustmentType`: `TDS`, `DISCOUNT`, `SHORT_PAY`, `WRITE_OFF`; `amount`, `adjustedOn`).
   - **CreditNote:** `creditNoteNo` (unique per org), `customerId`, `invoiceId`, `issuedOn`, `amount` (incl. GST).
   - All amounts `> 0` (CHECK constraints); RLS; invoice/customer/receipt references are `RESTRICT`.
   - `Invoice.paidAmount` = Σ allocations, `outstandingAmount` = total − allocations − adjustments − credit notes: cached columns written only by `lib/services/receiptService.ts`.
   - **`PaymentEntry` is deprecated:** read-only history (app role: `SELECT`, `DELETE` only); every row was copied to `Receipt` with the same id. Dropped after one release.
7. **PaymentPromise (P2-T5a):** a customer's commitment to pay `amount` (> 0) by `promisedFor` (≥ `madeOn`). Optional `invoiceId` (SET NULL on delete), `followUpId` (set when logged from a follow-up; SET NULL), `assigneeId` (a member's user id), `createdById`. Customer FK RESTRICT. RLS like every tenant table. **Kept / broken / open is computed, never stored** (`lib/domain/receivables/promises.ts`). Named `PaymentPromise` because `Promise` would clash with JavaScript's `Promise` type.
8. **Imports (P3-T1a, ADR 0005):**
   - **ImportBatch:** one uploaded file. `kind` enum `ImportKind`; `status` enum `ImportStatus` (PREVIEWED → COMMITTED → ROLLED_BACK, or DISCARDED); `fileName`, `fileSha256`, `asOf` (date); `rowCount`, `readyCount`, `readyTotal` Decimal(14,2); who and when for create, commit and rollback.
   - **ImportMapping (P3-T1b):** columns a person chose for a file layout: `kind`, `signature` (the heading row's text normalised and joined by "|"; the app keeps ≤ 500 characters, the DB allows ≤ 2,000), `columns` (JSONB object, field → 0-based column), who created it; unique per organization + kind + signature. Never file contents.
   - **ImportRow:** a staged line: `rowNumber` (≥ 1), `status` enum `ImportRowStatus` (READY/DUPLICATE/SKIPPED/ERROR), `data` (JSONB, normalised values; amounts as text), `message`. Cascades with its batch.
   - `Customer`, `Vendor`, `Invoice`, `VendorInvoice` gain `importBatchId` (SET NULL). Bills also gain `externalRef`, with a unique index on `(organizationId, externalRef)`, so a bill is never imported twice.
   - Both tables have RLS. App role: SELECT, INSERT, UPDATE, DELETE.
9. **Cash position (P4-T1):**
   - **BankBalanceSnapshot:** what the bank showed: `accountLabel` (1–60 chars, spaces tidied), `asOf` (date), `balance` Decimal(14,2) (negative = overdraft / cash credit in use), `note`, `createdById`. Append-only for editing: the app role has SELECT, INSERT, DELETE (a mistaken entry can be removed, audited) but no UPDATE. Cash today is computed (`lib/domain/cashflow/cash.ts`).
   - **Commitment:** a known future payment that isn't a vendor bill: `label` (1–100), `kind` enum `CommitmentKind` (SALARY, RENT, EMI, GST, TDS, OTHER), `amount` (> 0), `frequency` enum `CommitmentFrequency` (ONCE, WEEKLY, MONTHLY, QUARTERLY, YEARLY), `firstDueOn`, `endsOn` (≥ firstDueOn, optional), `active`, `notes`. Due dates are computed, never stored (`lib/domain/cashflow/commitments.ts`). App role: SELECT, INSERT, UPDATE; never deleted (stopped instead).
   - Both have RLS; every change is audited.
10. **WeeklyPlan:** Persisted weekly cash outlook snapshots.
11. **AuditLog (P1-T6):** Append-only record of money-affecting changes: `organizationId`, `actorId` (user id, no FK so history survives user removal), `entity` (the list in `lib/audit.ts` `AUDITED_ENTITIES`: invoices, receipts, allocations, adjustments, credit notes, promises, parties, vendor bills and payments, expenses, imports, bank balances, commitments, memberships), `entityId`, `action` (enum `AuditAction`: `CREATE`/`UPDATE`/`DELETE`), `before`/`after` (JSONB; money stored as exact decimal strings), `at`. Indexed on `(organizationId, at)` and `(organizationId, entity, entityId)`. RLS-scoped like every tenant table; the app role has only `INSERT` and `SELECT`. Written by `writeAudit(tx, …)` in `lib/audit.ts`, always inside the transaction that makes the change.
12. **LoginFailure (P1-T7a):** one row per failed sign-in: `emailHash`, `ipHash` (HMAC-SHA256 with `NEXTAUTH_SECRET`, never raw values), `createdAt`. **Not tenant data** (no `organizationId`, no RLS): used before sign-in. App role: `SELECT, INSERT, DELETE`. Rows older than a day are deleted as new failures arrive.
   - **Payments are protected (P1-T6):** `PaymentEntry → Invoice` and `VendorPayment → VendorInvoice` are `ON DELETE RESTRICT` (were `CASCADE`). A bill with payments can't be deleted; reverse the payments first.

```mermaid
erDiagram
  Organization ||--o{ AuditLog : has
  Invoice ||--o{ PaymentEntry : "deprecated"
  Customer ||--o{ Receipt : "RESTRICT"
  Receipt ||--o{ ReceiptAllocation : "RESTRICT"
  Invoice ||--o{ ReceiptAllocation : "RESTRICT"
  Invoice ||--o{ Adjustment : "RESTRICT"
  Invoice ||--o{ CreditNote : "RESTRICT"
  VendorInvoice ||--o{ VendorPayment : "RESTRICT"
  ImportBatch ||--o{ ImportRow : "CASCADE"
  ImportBatch ||--o{ Invoice : "SET NULL"
  ImportBatch ||--o{ VendorInvoice : "SET NULL"
  Organization ||--o{ BankBalanceSnapshot : has
  Organization ||--o{ Commitment : has
```

## Multi-Tenant Indexing Standard (P1-T3)
Every tenant-scoped table has an index starting with `organizationId` to ensure optimal query plans and zero cross-tenant index scans:
- `Customer`: `[organizationId]`, `[organizationId, name]`
- `Invoice`: `[organizationId]`, `[organizationId, customerId]`, `[organizationId, dueDate]`, `[organizationId, status]`
- `FollowUp`: `[organizationId]`, `[organizationId, invoiceId]`
- `PaymentEntry`: `[organizationId]`, `[organizationId, invoiceId]`
- `Receipt`: `[organizationId, receivedOn]`, `[organizationId, customerId]`; `ReceiptAllocation`: `[organizationId, invoiceId]`, `[receiptId]`; `Adjustment`, `CreditNote`: `[organizationId, invoiceId]`
- `Vendor`: `[organizationId]`, `[organizationId, name]`
- `ExpenseCategory`: `[organizationId]`, `[organizationId, name]` (unique)
- `Expense`: `[organizationId]`, `[organizationId, expenseDate]`
- `VendorInvoice`: `[organizationId]`, `[organizationId, vendorId]`, `[organizationId, dueDate]`
- `VendorPayment`: `[organizationId]`, `[organizationId, vendorInvoiceId]`
- `BankBalanceSnapshot`: `[organizationId, accountLabel, asOf]`; `Commitment`: `[organizationId, active]`

