# Migration Runbook & Rollback Procedures

This document tracks all database schema migrations, safety notes, and documented rollback steps.

---

## 2026-10-18: `20261018093500_money_columns_to_decimal` (Task `P1-T2`)

- **Objective:** Convert monetary columns across 5 tables (`Invoice`, `PaymentEntry`, `Expense`, `VendorInvoice`, `VendorPayment`) from IEEE-754 `DoublePrecision` (`Float`) to PostgreSQL `DECIMAL(14,2)`.
- **Target Tables & Columns:**
  - `Expense`: `amount`, `gstAmount`
  - `Invoice`: `invoiceAmount`, `gstAmount`, `paidAmount`, `outstandingAmount`
  - `PaymentEntry`: `amount`
  - `VendorInvoice`: `invoiceAmount`, `gstAmount`, `paidAmount`, `outstandingAmount`
  - `VendorPayment`: `amount`
- **Safety Assessment:**
  - Destructive statements: None. Columns are altered in-place with type casting.
  - Locks: Short table locks during `ALTER COLUMN ... SET DATA TYPE`. Acceptable on development and maintenance windows.
  - Data Truncation: Floating-point precision beyond 2 decimal places (sub-paise fractions) rounds to 2 decimal places according to standard PostgreSQL numeric casting rules.

### Rollback SQL
If rollback is required, execute the following SQL to cast the columns back to `DOUBLE PRECISION`:

```sql
-- Rollback 20261018093500_money_columns_to_decimal

ALTER TABLE "Expense" ALTER COLUMN "amount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "gstAmount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "Invoice" ALTER COLUMN "outstandingAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "invoiceAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "paidAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "gstAmount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "PaymentEntry" ALTER COLUMN "amount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "VendorInvoice" ALTER COLUMN "invoiceAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "gstAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "paidAmount" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "outstandingAmount" SET DATA TYPE DOUBLE PRECISION;

ALTER TABLE "VendorPayment" ALTER COLUMN "amount" SET DATA TYPE DOUBLE PRECISION;

-- Delete migration record from Prisma migrations table
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261018093500_money_columns_to_decimal';
```
