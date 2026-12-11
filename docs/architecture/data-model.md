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
   - `User.role` is **deprecated** (nullable since P1-T5, unused by the app) and will be dropped in a later release.
3. **Customer:** B2B buyers with credit limit, GSTIN, segment, and assigned collector. Scoped by `organizationId`.
4. **Vendor:** Suppliers with GSTIN, Udyam number, MSME category, and agreement flags. Scoped by `organizationId`.
5. **Invoice:** Sales invoices with `Decimal(14,2)` money amounts. `status` is the enum `PaymentStatus` (`UNPAID`/`PARTIAL`/`PAID`, same on `VendorInvoice`); overdue is computed from `dueDate`, never stored (ADR 0003). Scoped by `organizationId`.
6. **Receipt & ReceiptAllocation:** Cash receipts allocated across multiple invoices.
7. **Promise:** Customer commitment to pay by a specified date.
8. **Commitment:** Fixed outflows for salary, rent, EMI, and tax.
9. **WeeklyPlan:** Persisted weekly cash outlook snapshots.
10. **AuditLog (P1-T6):** Append-only record of money-affecting changes: `organizationId`, `actorId` (user id, no FK so history survives user removal), `entity` (`Invoice`, `PaymentEntry`, `VendorInvoice`, `VendorPayment`, `Expense`), `entityId`, `action` (enum `AuditAction`: `CREATE`/`UPDATE`/`DELETE`), `before`/`after` (JSONB; money stored as exact decimal strings), `at`. Indexed on `(organizationId, at)` and `(organizationId, entity, entityId)`. RLS-scoped like every tenant table; the app role has only `INSERT` and `SELECT`. Written by `writeAudit(tx, …)` in `lib/audit.ts`, always inside the transaction that makes the change.
11. **LoginFailure (P1-T7a):** one row per failed sign-in: `emailHash`, `ipHash` (HMAC-SHA256 with `NEXTAUTH_SECRET`, never raw values), `createdAt`. **Not tenant data** (no `organizationId`, no RLS): used before sign-in. App role: `SELECT, INSERT, DELETE`. Rows older than a day are deleted as new failures arrive.
   - **Payments are protected (P1-T6):** `PaymentEntry → Invoice` and `VendorPayment → VendorInvoice` are `ON DELETE RESTRICT` (were `CASCADE`). A bill with payments can't be deleted; reverse the payments first.

```mermaid
erDiagram
  Organization ||--o{ AuditLog : has
  Invoice ||--o{ PaymentEntry : "RESTRICT"
  VendorInvoice ||--o{ VendorPayment : "RESTRICT"
```

## Multi-Tenant Indexing Standard (P1-T3)
Every tenant-scoped table has an index starting with `organizationId` to ensure optimal query plans and zero cross-tenant index scans:
- `Customer`: `[organizationId]`, `[organizationId, name]`
- `Invoice`: `[organizationId]`, `[organizationId, customerId]`, `[organizationId, dueDate]`, `[organizationId, status]`
- `FollowUp`: `[organizationId]`, `[organizationId, invoiceId]`
- `PaymentEntry`: `[organizationId]`, `[organizationId, invoiceId]`
- `Vendor`: `[organizationId]`, `[organizationId, name]`
- `ExpenseCategory`: `[organizationId]`, `[organizationId, name]` (unique)
- `Expense`: `[organizationId]`, `[organizationId, expenseDate]`
- `VendorInvoice`: `[organizationId]`, `[organizationId, vendorId]`, `[organizationId, dueDate]`
- `VendorPayment`: `[organizationId]`, `[organizationId, vendorInvoiceId]`

