# API & Route Handler Contracts

Specifications for server actions, route handlers, and export APIs.

## Conventions
- **Authorization (P1-T5):** every server action and route handler starts with `authorize(permission)` from `lib/auth/guard.ts`; every page calls `requirePagePermission(permission)`. Both return a tenant-scoped client (`db`) for the session's organization. Role → permission map: `lib/auth/permissions.ts`; user-facing table: `docs/user-guide/roles.md`. `tests/unit/authz-guard.test.ts` fails CI if a page, action or route skips the check.
- **Denied requests:** server actions return `{ error: "Your role doesn't allow this. Ask your company's owner to change your access." }`; signed-out actions return `{ error: "Your session has ended. Please sign in again." }`. Pages redirect to `/login` (signed out) or `/no-access` (no permission).
- **Sessions (P1-T7a):** JWT, 7-day max age. The `jwt` callback re-reads the user's membership at most every 5 minutes (`lib/auth/session-refresh.ts`): a changed role applies, a removed member's session loses its organization (every guard then returns 401 / redirects to `/login`).
- **Sign-in rate limit (P1-T7a):** credentials `authorize` refuses with `TOO_MANY_ATTEMPTS` after ≥ 5 failures per email or ≥ 20 per IP (first `X-Forwarded-For` address) in 15 minutes, before checking the password (`lib/auth/login-limit.ts`, table `LoginFailure` with HMAC-SHA256 hashes only).
- **Tenant scoping:** all data access goes through the tenant-scoped client (`lib/db/tenant.ts`); the organization always comes from the session, never from the request.
- **Input validation:** server actions still read `FormData` by hand; moving them to Zod schemas is tracked in `docs/BACKLOG.md`.
- Responses return typed result objects; errors are plain and actionable.

## Server actions
| Action | File | Permission |
|---|---|---|
| `createCustomer` / `updateCustomer` | `app/customers/actions.ts` | `customer:create` |
| `createInvoice` | `app/invoices/actions.ts` | `invoice:create` |
| `addPayment` | `app/invoices/[id]/payment/actions.ts` | `receipt:record` |
| `recordReceipt` / `applyOnAccount` | `app/receipts/actions.ts` | `receipt:record` |
| `addAdjustment` / `addCreditNote` | `app/invoices/[id]/adjust/actions.ts` | `receipt:adjust` |
| `createFollowUpAction` | `app/invoices/[id]/followup/actions.ts` | `followup:create` |
| `logPromise` | `app/promises/actions.ts` | `followup:create` |
| `createVendor` / `updateVendor` | `app/vendors/actions.ts` | `vendor:create` |
| `createVendorInvoice` | `app/vendor-invoices/actions.ts` | `payable:create` |
| `addVendorPayment` | `app/vendor-invoices/[id]/payment/actions.ts` | `payable:pay` |
| `createExpense` | `app/expenses/actions.ts` | `expense:create` |
| `addTeamMember` / `changeTeamRole` / `removeTeamMember` | `app/settings/team/actions.ts` | `team:manage` |
| `changePassword` | `app/settings/password/actions.ts` | `account:password` |
| `addBalance` / `removeBalanceAction` / `removeAccountAction` / `saveCommitment` | `app/cash/actions.ts` | `cash:manage` |
| `startImport` / `commitImportAction` / `rollbackImportAction` / `discardImportAction` / `matchPartyAction` | `app/imports/actions.ts` | `data:import` |

Team actions (P1-T7b) validate input with zod, lock the organization's `Membership` rows (`SELECT … FOR UPDATE`) and apply `lib/auth/team.ts` rules (at least one Owner; no self-removal; no duplicates) in one transaction with an `AuditLog` row (`entity = 'Membership'`). Errors come back as `{ error }` with a plain message. `changePassword` requires the current password.

Every action above that creates an invoice, vendor bill, expense or payment writes `AuditLog` rows in the same transaction (`lib/audit.ts`); if the audit write fails, the change is rolled back. `addPayment` / `addVendorPayment` lock the bill (`SELECT … FOR UPDATE`) and validate the amount inside that transaction via `settlePayment` (`lib/domain/settlement.ts`); an amount above the outstanding balance returns `{ error }` and nothing is written. A static test (`tests/unit/audit-guard.test.ts`) fails if a money write in `app/` or `lib/` has no matching `writeAudit`.

## Pages
| Page | Permission |
|---|---|
| `/audit` | `audit:view` (Owner only) |
| `/settings` | `account:password` (every role; shows Team to the Owner) |
| `/settings/team` | `team:manage` (Owner only) |
| `/settings/password` | `account:password` |
| `/imports`, `/imports/new`, `/imports/[id]` | `data:import` (Owner, Accounts) |
| `/cash` | `cashflow:view` (forms shown with `cash:manage`) |
| `/cash/commitments/new`, `/cash/commitments/[id]` | `cash:manage` |

## Route Handlers

### `GET /api/export`
- **Authentication:** Required (NextAuth session).
- **Authorization:** one permission per `entity` (checked after the query is validated):
  | `entity` | Permission |
  |---|---|
  | `customers` | `export:customers` |
  | `invoices` | `export:invoices` |
  | `collection` | `export:collection` |
  | `vendors` | `export:vendors` |
  | `expenses` | `export:expenses` |
  | `vendor-invoices` (alias `supplier-invoices`) | `export:vendor-invoices` |
- **Status Codes:**
  - `400 Bad Request`: missing `type` or `entity`, or unknown `entity`.
  - `401 Unauthorized`: no session or no active organization.
  - `403 Forbidden`: the role lacks the entity's export permission (e.g. SALES exporting vendors).
  - `200 OK`: file (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` or `application/pdf`).
- **Scoping:** all queries are tenant-scoped to `session.user.organizationId`.

### Receipts (P2-T2b)
- `recordReceipt(formData)`: `customerId`, `amount` (text, ≤ 2 decimals, commas allowed), `receivedOn` (YYYY-MM-DD), `method` (`CASH|UPI|BANK|CHEQUE|OTHER`), optional `reference`/`notes`, `mode` (`OLDEST_FIRST|MANUAL|ON_ACCOUNT`); with `MANUAL`, one `alloc:<invoiceId>` field per invoice (blank = skip). Returns `{ success, receiptId, message }` (e.g. "Receipt saved. ₹15,000.00 applied to 2 invoices.") or `{ error }`. Refusals write nothing.
- `applyOnAccount(formData)`: `receiptId`, `mode` (`OLDEST_FIRST|MANUAL`), `alloc:<invoiceId>` fields for `MANUAL`.
- Both run one transaction through `lib/services/receiptService.ts`: lock (receipt, then invoices by id), read balances from the ledger, check with `lib/domain/receivables/allocation.ts`, write receipt/allocations, update the invoices' cached balance, audit (`Receipt`, `ReceiptAllocation`, `Invoice`).

### Adjustments and credit notes (P2-T2c)
- `addAdjustment(formData)`: `invoiceId`, `type` (`TDS|DISCOUNT|SHORT_PAY|WRITE_OFF`), `amount` (≤ 2 decimals), `date` (YYYY-MM-DD, not future), optional `notes`.
- `addCreditNote(formData)`: `invoiceId`, `creditNoteNo` (≤ 50 chars, unique per company; a same-moment duplicate is caught by the unique index), `amount`, `date`, optional `notes`.
- Both lock the invoice, check against the ledger balance, write the row and the invoice's cached balance with audit rows in one transaction. Returns `{ success, message: "… Outstanding is now ₹X." }` or `{ error }`.

### Customers and vendors (P2-T4a)
- `createCustomer` / `updateCustomer` (`app/customers/actions.ts`, permission `customer:create`) and `createVendor` / `updateVendor` (`app/vendors/actions.ts`, `vendor:create`). Input is validated with zod (`lib/validation/parties.ts`): GSTIN via `checkGstin` (`lib/domain/parties/identifiers.ts`), Udyam via `checkUdyam`, money as exact Decimal (commas allowed, ≥ 0, ≤ 2 decimals), days 0–365. Updates take a hidden `id` and the **whole form**: a field left out is saved as empty. Another company's id returns "… not found." Amounts in every money form go through `parseAmountInput` (`lib/money.ts`): digits with commas and ≤ 2 decimals only, no exponents, at most DECIMAL(14,2). Each write has an `AuditLog` row (`Customer` / `Vendor`, before/after for updates).

### Promises (P2-T5a)
- `logPromise(formData)`: `customerId`, `amount` (`parseAmountInput`), `madeOn`, `promisedFor` (YYYY-MM-DD), optional `invoiceId` (must be this customer's), `assigneeId` (must be a member of the organization), `notes`. Audited (`PaymentPromise`).
- `createFollowUpAction` (now zod-validated): with `status = PROMISED`, `promiseAmount` and `promisedFor` are required; the follow-up and the promise are saved in one transaction (a refused promise saves neither). The promise is assigned to the person logging it.
- Message helpers shared by actions live in plain modules (e.g. `app/promises/messages.ts`): anything exported from a server-action file becomes a callable endpoint, and `tests/unit/authz-guard.test.ts` refuses that.

### Imports (P3-T4)
- `startImport(form)`: multipart `kind` (`CUSTOMER_OUTSTANDING` | `VENDOR_OUTSTANDING`), `file` (.xlsx/.csv, ≤ 5 MB, ≤ 5,000 rows), `asOf` (`YYYY-MM-DD`, not in the future, India time), `creditDays` (0–365, default 30). Optional (P3-T1b): `col_headerRow` (0–19) with `col_party`, `col_amount`, `col_ref`, `col_billDate`, `col_dueDate`, `col_overdue` (0–199 or empty), `rememberColumns=on`, `chooseColumns=1`. Creates a PREVIEWED batch and redirects to `/imports/[id]`; or returns `{ error, columns: { rows, guess } }` when columns must be chosen. Nothing is written outside the batch tables (and `ImportMapping` when remembering).
- `commitImportAction(batchId)`: PREVIEWED → COMMITTED; creates bills and new parties; audited. Errors: not found, already committed/discarded, nothing to import, conflict (concurrent import).
- `rollbackImportAction(batchId, confirm=on)`: COMMITTED → ROLLED_BACK; refused while receipts, payments, adjustments, credit notes, follow-ups or promises point at its bills; audited.
- `discardImportAction(batchId)`: PREVIEWED → DISCARDED.
- `matchPartyAction(batchId, partyKey, partyId)` (P3-T3): while PREVIEWED, says a new name is an existing customer/vendor (`partyId`), or new again (`''`). Errors: not found, not a preview, party not found (incl. another company's), no bills with that name. Commit then refuses with "PARTY_GONE" if the chosen party was deleted.
- `GET /imports/[id]/errors` (route handler, `data:import`): CSV (UTF-8 with BOM) of the batch's non-ready lines: `Row, Status, Party, Bill no., Due date, Amount, Why`. Cells starting with `= + - @` are prefixed with `'`. 404 for an unknown or other company's batch.
- Server-action body limit is raised to 6 MB in `next.config.ts` for the upload.

### Cash and commitments (P4-T1)
- `addBalance(form)`: `accountLabel` (1–60), `balance` (amount text, ≤ 2 decimals), `overdrawn=on` (makes it negative), `asOf` (`YYYY-MM-DD`, not after today, India time), `note` (≤ 200). Creates a `BankBalanceSnapshot`; audited.
- `removeBalanceAction(form)`: `id`. Deletes one entry of this company; audited with the removed row.
- `removeAccountAction(form)`: `accountLabel`. Deletes every entry of that account (name compared ignoring case and spaces); one audit row whose `before` holds the account and all removed entries. Unknown account → "not found".
- `saveCommitment` with `id` (edit) also needs `active` = `on`/`off`; without it: "Choose the status (active or stopped)."
- `saveCommitment(form)`: `label` (1–100), `kind` (SALARY/RENT/EMI/GST/TDS/OTHER), `amount` (> 0), `frequency` (ONCE/WEEKLY/MONTHLY/QUARTERLY/YEARLY), `firstDueOn`, `endsOn` (optional, ≥ firstDueOn), `notes`; with `id`: an edit, and `active` (`on`/`off`) stops or restarts it. Audited; redirects to `/cash`.
