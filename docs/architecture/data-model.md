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
5. **Invoice:** Sales invoices with `Decimal(14,2)` money amounts and computed status. Scoped by `organizationId`.
6. **Receipt & ReceiptAllocation:** Cash receipts allocated across multiple invoices.
7. **Promise:** Customer commitment to pay by a specified date.
8. **Commitment:** Fixed outflows for salary, rent, EMI, and tax.
9. **WeeklyPlan:** Persisted weekly cash outlook snapshots.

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

