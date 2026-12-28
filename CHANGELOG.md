# Changelog
## [Unreleased]
### Added
- **P4-T3: 13-week cash forecast.** New **Cash Forecast** page: cash at the end of each of the next 13 weeks from cash today, customers' expected payments (how each customer pays, trusted promises), vendor bills and commitments; an expected and a careful line, the first week cash runs short and the worst gap, and the assumptions in plain words.
- **P4-T2: customer payment behaviour.** Each customer page shows **How they pay**: usually how many days after the due date, the slow case, whether they are getting slower, and promises kept, from fully paid invoices of the last 12 months (falls back to customers of the same segment, all customers, or an assumption when there are fewer than 3). The cash forecast (next) will use it.
- **P4-T1: bank balance and commitments** (migration `20261228090000_cash_position`). New **Cash & Commitments** page: enter each bank account's balance (overdraft as minus) and see **cash today** with a warning when it is over 7 days old; add salary, rent, EMI, GST/TDS payments that repeat (weekly to yearly, with an optional last date) and see each one's next due date and the total due in the next 13 weeks. Owner and Accounts change them, Viewer sees them; every change is audited. A closed or mistyped account can be removed as a whole; forms keep what you typed when something is wrong.
- **P3-T1b: choose and remember columns** (migration `20261212150000_import_mappings`). When an upload's headings aren't recognised, the form shows the file's first rows and lets you pick the heading row and the party, amount, bill no., dates and overdue columns. Tick Remember and the next file with the same headings is read straight away. "Upload again and choose the columns" on a preview fixes a wrong guess. The file itself is still never stored.
- **P3-T3: party matching on import.** The preview lists names in the file that look like an existing customer or vendor (ignoring M/s, Pvt Ltd, punctuation, Shree/Shri, small spelling differences) under **Check these names**. Choose **Same as …** or **Create new**; nothing is joined automatically. Commit uses the choice and records it in the audit log; undo never removes the matched party. No migration.
- **P3-T4a: import screens** (`/imports`, sidebar **System → Import Data**; Owner and Accounts).
  - Upload a Tally/Busy Bills Receivable or Bills Payable file with the report date, then see every line as Ready, Already imported, Skipped or To fix, with counts you can click to filter.
  - Import, discard the preview, or undo a committed import (with a confirmation tick). Download the lines that won't be imported as a CSV with the reason for each.
  - New permission `data:import`. No migration.
- **P3-T1a: import framework** (migration `20261212090000_import_framework`, ADR 0005).
  - A Tally/Busy outstanding-bills file (customers or vendors, .xlsx or .csv) is previewed row by row first, showing ready, duplicate, skipped and error rows and the total. It is then committed in one go and can be rolled back as a whole while nothing has been recorded against its bills.
  - Uploading the same file again creates nothing twice. New parties are created, and existing ones are matched by name.
  - Service and database only: the upload screen comes in P3-T4.
- **P2-T7a: customer page** (`/customers/[id]`).
  - It shows what the customer owes, how much is overdue, money on account and the net, with **Over credit limit** when it applies.
  - It also shows risk with broken promises, unpaid invoices, promises and recent receipts, with Record receipt and Log a promise buttons.
  - Hindi labels are shown on the key figures.
  - The customer list gains an **Owes / बकाया** column showing the amount on account, and customer names now open this page.

### Changed
- **P2-T6a: dashboard figures corrected.**
  - "Net Cash Position" is now **Net cash movement**: money in minus money out in the period, not a bank balance.
  - "GST Cash Blocked" is now **Net GST on Unpaid Sales**. It subtracts GST marked eligible on purchases, then takes the unpaid share, so it no longer overstates.
  - "GST Credit Pending" is removed. Its framing was inaccurate. The 180-day ITC clock follows after CA review.
  - The GST rate-mix chart is removed.
  - The GST leakage audit is reduced to one line, "GST Not Marked Eligible".
  - GST labels on the dashboard, GST page and README no longer state tax rules: "GST on Purchases (Marked Eligible)" and "Net GST (Estimate)".
- **P2-T5b: customer risk uses logged promises.**
  - A customer is High risk from promises when they owe money, broke 2 or more promises, and broke at least half of the promises decided in the last 6 months.
  - The dashboard shows broken promises as "2 of 5".
  - Follow-ups marked Promised before promises existed still count.
  - A follow-up with a logged promise is counted once.

### Added
- **P2-T5a Promises to pay** (migration `20261211230000_payment_promises`): log a customer's promise (amount, date, optional invoice, who follows up) from a follow-up marked "Promised to Pay" or from the new **Promises** page. Each promise shows as Open, Kept or Broken, worked out from receipts (never typed in), with how much came in time. Audited.
- **P2-T4a Customer and vendor details** (migration `20261211210000_party_fields`): customers get GSTIN, credit limit and segment; vendors get GSTIN, Udyam number, MSME category, written-agreement flag and agreed payment days. GSTIN is checked for format and check character. New **Edit** pages for customers and vendors (previously they couldn't be changed). Adds and edits are recorded in the Audit Log. No legal deadline is computed from the vendor fields yet.
- **P2-T2c Adjustments and credit notes:** on an invoice, Owner and Accounts can record TDS deducted by the customer, a discount, an accepted short payment, a write-off, or a credit note (number unique per company). They lower the outstanding but are not counted as cash collected. New permission `receipt:adjust`. No database change.
- **P2-T2b Receipts:** one payment can settle several invoices (oldest due first, or amounts typed per invoice); anything left stays **on account** as an advance and can be applied later. New pages **Receipts** (`/receipts`, with total held on account), **Record a receipt** (`/receipts/new`) and receipt detail (`/receipts/[id]`). Invoices link to their receipts. No database change.
### Security
- **P1-T7c Passwords** (migration `20261211190000_password_change_flags`): people added with a temporary password must choose their own at first sign-in; until then every page except Change password is refused (checked on the server). Changing a password signs you out and ends your other sessions within about 5 minutes. Sign-in now says "Email or password is incorrect." for both an unknown email and a wrong password.
### Added
- **P1-T7b Team management:** Owners add people (name, email, role, temporary password), change roles and remove access at **Settings → Team**; everyone can change their own password at **Settings → Change password**. The company always keeps one Owner; changes are locked against races and recorded in the Audit Log. The **Settings** link in the sidebar (previously a dead link) now works. New permissions `team:manage` (Owner) and `account:password` (all roles).
### Security
- **P1-T7a Sign-in hardening** (migration `20261211140000_login_rate_limit`): sessions last 7 days (was 30); a removed user loses access and a role change applies within 5 minutes (was: at next sign-in); 5 wrong passwords per email or 20 per IP in 15 minutes pause sign-in for 15 minutes. Failed attempts are stored as keyed hashes only. ADR 0011.
### Changed
- **P2-T2a Receivables ledger** (migration `20261211170000_receipt_ledger`, ADR 0012): payments are now recorded as receipts allocated to invoices, with tables ready for adjustments (TDS, discount, short payment, write-off) and credit notes. All past payments were moved over (same ids, totals checked to the paisa). An amount entered as "already paid" on a new invoice is kept as an opening receipt and, as before, not counted as collected; the invoice page shows it as "Paid before entry". The old payments table is read-only history and will be removed in a later release.
- **P2-T3 part 2** (migration `20261211150000_payment_status_enum`): invoice and vendor-bill `status` can only be Unpaid, Partly paid or Paid; "Overdue" is always worked out from the due date. Any old rows stored as Overdue are converted from their amounts.
- **P2-T1 part 2:** dashboard GST figures and the cash-flow actuals/projection split moved to `lib/domain/gst/kpis.ts` and `lib/domain/cashflow/period.ts`; no output change (verified on 120 rendered figures). `tests/unit/gst-kpis.test.ts` now tests the production code instead of a copy. Formulas documented in `docs/domain/dashboard-metrics.md`.
- **P2-T1 Domain layer (part 1):** GST maths, overdue/aging and customer-risk rules moved to `lib/domain/gst` and `lib/domain/receivables` as pure, tested functions (old `lib/utils/invoice.ts`, `lib/utils/aging.ts`, `lib/analytics/` removed). Lint now blocks database/framework imports in `lib/domain`.
### Fixed
- Follow-up form: the suggested next date was one day early for users in India (it was computed in UTC).
- **Cash Flow page** failed to load (server error) since P1-T4b: it fetched data without the company. Fixed; the company is now a required argument, so the compiler catches this.
- **P2-T3 part 1:** invoices, vendor bills, customers, vendors, payables queue, follow-ups and exports decide "overdue" with one rule (`isOverdue`) and the India date; the follow-up form no longer rejects today's date as "in the past" before 05:30 IST. Guard test added.
- Dashboard: "overdue" (receivables, vendor bills, aging, risk) now uses the India date, not server time. Between 00:00 and 05:30 IST bills due the previous day were shown as not overdue; vendor bills due *today* were shown as overdue. A payment promise dated today no longer counts as broken until the day has passed.
- Dashboard aging buckets and top overdue customers were summed as floating-point numbers; now summed as `Decimal`.
### Docs
- ADR 0003 "Overdue is computed, never stored"; audit-log ADR renumbered to 0010 (0001–0009 reserved by the plan).
### Added
- **PX-T1 Pilot script** (`tools/pilot/`, throwaway, not in the app): `npm run pilot:plan` turns Tally/Busy Bills Receivable/Payable exports (`.xlsx`/`.csv`) plus a bank balance into a one-page Weekly Cash Plan PDF: 13-week balance chart with shortfall week, chase list, bills to pay, assumptions, disclaimer. No database. No 43B(h)/ITC deadlines (rules not CA-approved). Operator guide: `tools/pilot/README.md`.
- Calendar-date helpers in `lib/utils/date.ts` (`todayIST`, `parseDateOnly` for Indian/Tally formats, `mondayOf`, `addDays`, `diffDays`, `formatDateOnly`), reusable by the Phase 3 importer.
### Added
- **P1-T6 Audit log** (migration `20261211080000_audit_log`):
  - Every new invoice, vendor bill, expense, customer payment and vendor payment now writes an audit row (who, what, before/after, when) in the same database transaction. If the audit write fails, the change is not saved.
  - Audit rows can't be edited or deleted by the app: the database role only has add/read rights on `AuditLog`.
  - New **Audit Log** page (`/audit`, Owner only, permission `audit:view`): filter by record type, India time, money shown in ₹, "Former member" for removed users.
  - `lib/audit.ts` (`writeAudit`, exact decimal strings for money), `lib/domain/settlement.ts` (payment rule, see `docs/domain/settlement.md`), ADR 0010.
### Fixed
- **Two people paying the same bill at the same moment could overpay it.** Payments now lock the bill and check the balance inside the transaction.
- **A bill created as part-paid lost its opening paid amount on the next payment** (and could then be overpaid). Settlement now starts from the bill's stored paid amount.
- Server-action errors are logged through `lib/logger.ts` with the error code only (no row data); payment failures return a plain "Could not record the payment" message instead of a crash.
### Changed
- Deleting an invoice or vendor bill no longer silently deletes its payments: the database refuses while payments exist (`ON DELETE RESTRICT`).
### Security
- **P1-T5 Permissions** (migration `20261210150000_membership_role_enum`):
  - Roles are now enforced on the server. Before this, any signed-in user could open any page, run any action and export any data, whatever their role.
  - `lib/auth/permissions.ts`: five roles (`OWNER`, `ACCOUNTS`, `SALES`, `COLLECTOR`, `VIEWER`) mapped to 23 permissions.
  - `lib/auth/guard.ts`: `authorize()` in all 8 server actions and the export route (one permission per export entity; SALES can't export vendors, expenses or vendor bills); `requirePagePermission()` on all 20 pages.
  - New `/no-access` page; role-based home page; the sidebar shows only what the role may open; dead "Reports" link removed.
  - `Membership.role` is now a database enum; `User.role` is deprecated (nullable, unused).
  - Demo logins for `COLLECTOR` and `VIEWER` in the seed.
  - Docs: `docs/user-guide/roles.md` (Hindi/English labels), API contracts corrected (they described checks that didn't exist), README role matrix.
### Security
- **P1-T4b Tenancy hardening** (migration `20261210120000_tenancy_hardening`):
  - PostgreSQL Row-Level Security now actually isolates organizations. The app connects as the restricted role `cashflow_app`; all 9 tenant tables have a strict policy (no tenant set → zero rows); the tenant client sets `app.current_org` on every query, not only in transactions.
  - Login no longer puts users with no organization into `org_default_001`; they see "Your account isn't linked to a company yet. Ask your owner to invite you."
  - Tenant client now also scopes `upsert`, `createManyAndReturn` and `updateManyAndReturn`, and rejects updates that move a row to another organization.
  - `set_config` uses bind parameters (no SQL string building).
  - Supabase: Data API roles (`anon`, `authenticated`) lose access to application tables (`User` password hashes were exposed by default grants).
### Fixed
- **Recording a customer or vendor payment failed** with `base.$extends is not a function`: `withTenantTransaction` was broken since P1-T3. Fixed, with regression tests against a real database.
- `npm run db:seed` failed on a clean machine (`tsx` not installed); it now runs through `npx --yes tsx`, like `prisma.config.ts`.
- Sign-in errors are logged through `lib/logger.ts` with the reason code only (no email).
### Added
- `npm run test:integration`: real-PostgreSQL integration suite (41 tests) proving tenant isolation as the app role, including a guard that fails if any table loses its policy. Runs in CI against a Postgres 16 service.
- `MIGRATION_DATABASE_URL` env var (owner connection for migrations and seed); `docker/initdb/` creates the local app role and `cashflow_test` database.
- Docs: ADR 0001 Amendment 1, migration runbook entry with tested rollback and Supabase production setup, updated tenancy architecture, README, dev setup.

- **P1-T4 Tenant Migration of All Data Access**:
  - Replaced all raw `prisma` imports across 24 feature files (`app/**`, `lib/services/**`, `app/api/**`) with tenant-scoped client via `getSessionTenant()` / `getTenantClient(orgId)`.
  - Added ergonomic helper `getSessionTenant()` in `lib/db/tenant.ts` that resolves session `organizationId` and returns a typed, scoped client.
  - Wrapped transaction operations in `withTenantTransaction` to automatically provide a tenant-scoped client (`tenantTx`) with PostgreSQL RLS `app.current_org` active.
  - Encapsulated NextAuth credential user and membership lookups in `lib/db/users.ts`, strictly confining raw `prisma` usage to `lib/db/`.
  - Configured ESLint rule `no-restricted-imports` in `eslint.config.mjs` prohibiting `@/lib/db/prisma` outside `lib/db/`.
  - Added automated import guard unit test `tests/unit/tenancy-import-guard.test.ts` scanning the entire repository outside `lib/db/`.
  - Added comprehensive cross-tenant isolation test suite `tests/unit/cross-tenant.test.ts` verifying complete partitioning of customers, invoices, payments, vendors, dashboard metrics, and rejection of cross-tenant contamination.

- **P1-T3 Tenancy Foundation**:
  - Introduced `Organization` and `Membership` models to `prisma/schema.prisma` and connected 9 business domain models (`Customer`, `Invoice`, `FollowUp`, `PaymentEntry`, `Vendor`, `ExpenseCategory`, `Expense`, `VendorInvoice`, `VendorPayment`) with foreign keys and compound indexes starting with `organizationId`.
  - Implemented `lib/db/tenant.ts` providing Prisma Client extension (`createTenantClient` / `getTenantClient`), `withTenant` context management via `AsyncLocalStorage`, and `withTenantTransaction` setting `SET LOCAL app.current_org` for PostgreSQL Row-Level Security (RLS).
  - Drafted migration `20261022203000_tenancy_foundation` applying the zero-downtime 3-phase pattern: add nullable column -> backfill existing rows & users into default organization `org_default_001` -> enforce NOT NULL + compound indexes + PostgreSQL RLS policies.
  - Documented migration safety assessment and reversible rollback procedures in `docs/runbooks/migrations.md`.
  - Authored ADR 0001 (`docs/adr/0001-tenancy-multitenant-architecture.md`) establishing the two-tier multi-tenancy isolation strategy.
  - Updated NextAuth JWT and session callbacks in `lib/authOptions.ts` and `types/next-auth.d.ts` to attach `session.user.organizationId` and `session.user.role` from the active membership.
  - Updated `prisma/seed.ts` to be fully tenant-aware, generating default organization and memberships.
  - Added unit test suite in `tests/unit/tenancy.test.ts` (7 tests passing) covering query scoping, context isolation, and cross-tenant contamination detection.

- **P1-T2 Move Money Columns to Decimal**:
  - Migrated 11 monetary database columns across 5 models (`Invoice`, `PaymentEntry`, `Expense`, `VendorInvoice`, `VendorPayment`) from IEEE-754 `Float` to PostgreSQL `DECIMAL(14,2)` via migration `20261018093500_money_columns_to_decimal`.
  - Added operational migration runbook and rollback plan in `docs/runbooks/migrations.md`.
  - Rewrote `calculateGstAmounts` in `lib/utils/invoice.ts` using `Prisma.Decimal` and statutory residual balancing (`tax = gross - base` for tax-inclusive invoices), eliminating penny drift.
  - Refactored server actions across invoices, payments, vendor invoices, vendor payments, and expenses to perform exact Decimal arithmetic via `lib/money.ts`.
  - Refactored `dashboardService.ts`, `gstAnalyticsService.ts`, and `customerRisk.ts` to compute analytics with Decimal precision.
  - Fixed table list views across invoices, vendor invoices, payables queue, customers, and vendors to eliminate JavaScript Decimal string concatenation and object equality bugs, standardizing on `formatINR`.
  - Updated `prisma/seed.ts` to generate Decimal amounts and use `calculateGstAmounts`, preserving documented demo account logins.
  - Added `tests/unit/decimal-migration.test.ts` (5 tests) and updated GST calculation tests — all 56 tests passing.

- **P1-T1 Money Helpers & Decimal Migration Plan**:
  - Implemented canonical money module (`lib/money.ts`) utilizing `Prisma.Decimal` (zero new dependencies).
  - Enforced banking-grade financial rounding and reconciliation: unrounded intermediate calculations, statutory round-half-up (`roundHalfUp2`) per Section 170 CGST Act, banker's round-half-to-even (`roundBankers2`), zero-loss multi-part allocation (`allocate`), and residual tax balancing.
  - Added robust parser supporting Indian comma numbering (`1,23,456.78`), currency symbols, leading decimals (`.50`), and parenthetical accounting formats (`(1,23,456.78)`), with strict rejection of embedded hyphens and dates.
  - Authored ADR 0002 (`docs/adr/0002-money-decimal-representation.md`) detailing money representation, rounding rules, and the P1-T2 migration roadmap (`Float -> Decimal(14,2)`).
  - Added unit test suite in `tests/unit/money.test.ts` (26 tests passing) validating exact precision, Indian rounding, zero-loss proration, 10,000-iteration drift resistance, and INR formatting.

- **P0-T5 Docs Skeleton**:
  - Scaffolded full documentation tree (`docs/architecture/`, `docs/domain/`, `docs/adr/`, `docs/api/`, `docs/user-guide/`, `docs/runbooks/`).
  - Added canonical domain glossary in `docs/domain/glossary.md` enforcing standard terminology.
  - Added standard ADR template in `docs/adr/template.md`.

- **P0-T4 Hygiene & Production Safety**:
  - Removed unconditional `log: ['query']` from `lib/db/prisma.ts` with dev-only opt-in (`LOG_QUERIES=true`).
  - Added structured logger in `lib/logger.ts` with log levels, ISO timestamps, and automatic PII sanitization.
  - Added production guard to `prisma/seed.ts` preventing accidental execution when `NODE_ENV=production`.
  - Moved plaintext demo credentials from `README.md` to `docs/dev-setup.md`.
  - Replaced legacy `db push` references in documentation with `prisma migrate dev`.

- **P0-T3 Port Verification Scripts to Tests**:
  - Converted all 5 ad-hoc scripts in `scripts/` into pure Vitest unit tests under `tests/unit/` (`gst-calculation.test.ts`, `invoice-validation.test.ts`, `gst-kpis.test.ts`).
  - Deleted legacy `scripts/` directory.

- **P0-T2 Tooling & CI foundation**:
  - Vitest test runner configuration (`vitest.config.mts`) with TypeScript `@/*` path alias resolution.
  - Unit tests for environment variable validation (`tests/unit/env.test.ts`) and runner smoke tests (`tests/unit/smoke.test.ts`).
  - Runtime environment schema validation using Zod (`lib/env.ts`) and template (`.env.example`).
  - Code formatting configuration (`.prettierrc`, `.prettierignore`) and `format:check` npm script.
  - GitHub Actions CI workflow (`.github/workflows/ci.yml`) enforcing typecheck, lint, formatting, test, and build.
  - Architecture decision record in `docs/adr/0000-tooling-dependencies.md`.

## [v0-prototype] - 2026-10-10
### Added
- Baseline snapshot: exported synthetic database fixtures (`docs/fixtures/baseline-seed.json`, `docs/fixtures/baseline-seed.sql`) containing 10 prototype models.
- Agent operating pack (`AGENTS.md`, `.agent/workflows`, `.agent/rules`, `.agent/skills`).
- Comprehensive development plan, architecture guides, and compliance rules in `docs/`.

### Verified
- `npm run build` passes cleanly with Next.js 16.1.4 and React 19.
- Clean single-tenant baseline covering receivables tracking, follow-ups, payments, payables queue, expenses, and basic GST metrics.
