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
1. **Organization:** Multi-tenant root entity (`id`, `name`, `gstin`, `timezone`).
2. **Membership:** User-to-organization join table with role assignment (`OWNER`, `ACCOUNTS`, `SALES`, `COLLECTOR`, `VIEWER`).
3. **Customer:** B2B buyers with credit limit, GSTIN, segment, and assigned collector.
4. **Vendor:** Suppliers with GSTIN, Udyam number, MSME category, and agreement flags.
5. **Invoice:** Sales invoices with `Decimal(14,2)` money amounts and computed status.
6. **Receipt & ReceiptAllocation:** Cash receipts allocated across multiple invoices.
7. **Promise:** Customer commitment to pay by a specified date.
8. **Commitment:** Fixed outflows for salary, rent, EMI, and tax.
9. **WeeklyPlan:** Persisted weekly cash outlook snapshots.
