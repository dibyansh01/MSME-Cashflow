# DEVLOG.md — project diary (newest first)
*Written by `/implement` (drafts) and `/end-of-day` (final). Plain language: what happened, what was decided, why.*

## 2026-12-28 — P4-T3: forecast v1 (D4b–D4e)
- Pure `buildForecast` + `expectedReceiptDate` + `applyPromises` + `forecastAssumptions`; reused cash.ts, commitments.ts `dueDatesBetween`, behaviour.ts, `listPromises` (`sinceDays: 0` = open ones, `short` = remaining), Recharts (no new dependency).
- Decisions: careful line ignores promises (it is the "if things go wrong" line); promised amounts are capped at what is owed; commitments earlier this week are taken as paid; vendor bills at due date (protect-deadlines waits for CA-approved clocks); safety balance fixed at ₹0 until a setting exists.
- The pilot tool's `tools/pilot/plan.ts` keeps its own simplified copy (throwaway, PX-T1); P4-T7 replaces it.
- Guard test caught `dueDate < today` in the domain; switched to `diffDays`.
- Cross-review: blocker = on-account money double counted → `netOnAccount` (oldest due first) + `onAccountForAll` (one receipts read + allocations groupBy). Careful line for promised pieces = max(promise, P80 date). Commitments from asOf+1 (week index clamped to 0). `lagSources` and `onAccountUsed` in the output for the assumptions.

## 2026-12-28 — P4-T2: customer payment behaviour (D4a)
- Pure `customerBehaviour` (median rounds up, nearest-rank P80 ≥ median, CUSTOMER→SEGMENT→ORG→DEFAULT, trend 3 vs 6, reliability ≥ 60% over ≥ 3). `lagLabel` for UI words.
- Service loads the whole company once (pools need everyone even for one customer); settled = outstanding 0 with a non-opening receipt in the lookback; excluded in code: write-offs, any opening allocation. Settled date = max receipt date.
- Deviation from plan: no derived table/job yet (needs P4-T8 scheduler); on-demand is one query per input. Revisit if a company has > ~20k settled invoices a year.
- Customer page card only for roles with invoice:view and followup:view (same as risk).

## 2026-12-28 — Week-12 GO decision; P4-T1: bank balance and commitments [HUMAN GATE: migration, additive]
- **GO / NO-GO (H9): GO**, given by the owner on 2026-12-28 ("go ahead" to Phase 4).
- Owner also said the Supabase account is up. Not used for development or tests (the integration suite creates and deletes rows); the production upgrade stays the one-sitting runbook procedure, now 12 migrations.
- Built `BankBalanceSnapshot` (append-only for edits) and `Commitment` (stop, never delete), pure `lib/domain/cashflow/cash.ts` and `commitments.ts`, `lib/services/cashService.ts` (audited writes), `/cash` pages, permission `cash:manage`.
- Bug caught by a test before commit: `tenancy_hardening`'s default privileges grant new tables UPDATE/DELETE to the app role, so the intended "no UPDATE on balances / no DELETE on commitments" needed explicit REVOKEs. Local databases rebuilt after correcting the unreleased migration.
- Deferred: hiding expense cost-accounting views (plan A2) → P4-T9, ask the owner.

**Cross-review follow-ups:** onSubmit+startTransition in both cash forms (React 19 `<form action>` resets fields even on error); `key={savedId}` resets only after a save. `removeAccount` deletes by `accountKey` (case/space-insensitive) in one transaction with one audit row. `commitmentsDue(from,to)` + `HORIZON_DAYS=91` moved into the domain with unit tests (day 90 inclusive, day 91 out, stopped, ended). Integration: earlier-dated correction ignored, removing the wrong entry, removeAccount case variants and cross-org, edit without status refused, restarting a stopped commitment.

## 2026-12-12 — P3-T1b: column choice and remembered layouts [HUMAN GATE: migration, additive]
- Kept ADR 0005's "never store the raw file": the column picker is filled from the preview call's response, and the same form (file still selected: submitted with startTransition, not a form action, which would reset it) is sent again with the choice.
- `ImportMapping` keyed by org + kind + header signature; saved layouts are tried before the alias search; `chooseColumns` forces the picker starting from the saved layout.
- Cross-review (Sonnet): no blockers. Fixed: remembering is an upsert (double submit no longer fails); only a headings-like row is remembered, signature capped at 500 characters; a remembered layout that reads badly opens the picker; the preview says when a remembered layout was used; whitespace column values are "not chosen"; picker guesses limited to the 30 shown columns. Forget-layout screen → BACKLOG.
- Migration `20261212150000_import_mappings`: applied to dev/test/rehearsal, rollback tested in a transaction, RLS + grants checked. Production now 11 pending.

## 2026-12-12 — P3-T3: party matching
- Pure `lib/domain/imports/matching.ts` (match name, core without generic trade words, Dice score, suggestions ≥ 0.75, best 3). No dependency added (hand-written Dice).
- Suggestions computed at view time (`namesToCheck` in importReads), choice stored in staged row JSON (`matchedPartyId`), so no migration. `matchParty` locks the batch row (no-op update on PREVIEWED) to serialise with commit. Commit re-checks matched parties exist (PARTY_GONE) and audits `matchedParties`.
- Cross-review (Sonnet): no blockers. Fixed: suggestions were ~30 s for 500 names × 3,000 parties, now ~0.5 s (prepared once, pair index); Devanagari marks kept (\p{M}) plus Hindi प्रा./लि.; `$` in names no longer corrupts row notes; matched bills skipped when the party already has that bill number (re-import under another spelling); matchParty filters rows by JSON path; empty names match nothing. Tests added for each.
- Tuned on sample names: generic words (Enterprises, Traders…) made "Sai Enterprises"/"Shiv Enterprises" score 0.76; weighting the core 0.7 brought it to 0.23 while real variants stay ≥ 0.83.

## 2026-12-12 — P3-T4a: import screens
- Built `/imports` (list + empty state), `/imports/new` (upload form), `/imports/[id]` (counts as filters, rows, actions) and `/imports/[id]/errors` (CSV, formula-safe). Server actions in `app/imports/actions.ts`, all `authorize('data:import')`; reads in `lib/services/importReads.ts`; messages in a plain module so they are not endpoints.
- New permission `data:import` (Owner, Accounts). Server-action body limit 6 MB for the upload.
- Reused: importService (preview/commit/rollback/discard), formatINR, ui patterns from receipts/promises pages.
- Production run on Supabase was attempted on the owner's request: the read-only `migrate status` showed 10 pending; the next step (backup + deploy against the production host) was refused by the session's permission guard, so it was not done. The owner runs the runbook procedure, or allows the production connection explicitly.
- Mapping step of the plan's stepper deferred to P3-T1b.
- Cross-review (Sonnet): no blockers. Fixed: result messages now stay visible after the page changes state; tests for another company's batch, double commit, discard and wrong file type; `csvCell` extracted with unit tests (plain negative numbers no longer prefixed); error CSV queries only non-ready rows; clearer credit-days and file-type messages.

## 2026-12-12 — Production rehearsal and P3-T1a import framework
- The real Supabase state was behind my assumption: 9 pending, not 7, because tenancy_hardening and membership_role_enum were never applied there. I rehearsed on a copy built to that exact migration state, with data shaped to hit every conversion path (stored OVERDUE, payments versus opening receipts, two companies). It passed. Running it on Supabase was blocked by the permission system, so it's left to the owner, with the procedure in the runbook.
- Imports: the pilot parser moved into `lib/domain/imports/bills.ts` (rule 3: one parser). `readRows` gained `rowsFromFile(name, bytes)` for uploads.
- Errors sit on the staged row instead of a separate ImportRowError table. Each line has one outcome.
- Concurrency: commit and rollback claim the batch with a conditional `updateMany`. A test fires two commits at once, and exactly one succeeds.
- The audit guard requires one `writeAudit` per money write in the file, so the vendor and customer branches each pair their own write and audit, rather than hiding the write behind a delegate variable that the guard can't see.

## 2026-12-11 — P2-T7a: customer page
- The credit limit is compared with owes, not net. Money on account isn't committed to this customer's invoices until it's applied, so netting it would hide a breach.
- `onAccountByCustomer` reuses `totalOnAccount`, running two aggregates per customer for a page of 10. That's simple and tenant-scoped. If the list page size grows, replace it with a grouped query.
- `getCustomerRiskSummary(orgId, customerId?)` is shared by the dashboard and the customer page, so the risk badge is the same in both places.
- Sections are hidden by permission: money needs `invoice:view` and promises need `followup:view`. The page itself needs `customer:view`.

## 2026-12-11 — P2-T6a: metric fixes (no CA-gated parts)
- Split P2-T6. The ITC 180-day clock needs rule R6 (compliance-rules.md, CA review pending), and AGENTS.md forbids showing an unapproved rule. That part moves to P4-T4, which already has the CA gate.
- C6 "uncollected share" = GST in unpaid sales ÷ GST on sales, over the same period's invoices. It is capped at 1 and is 0 when there's no GST, so there is no division by zero. Rounding happens only at display.
- The GST wording on the dashboard and GST page now says "marked eligible" and "estimate; confirm with your CA" instead of making ITC claims. The README no longer cites s.17(5).
- Removed `GstRateMixChart`, `GstLeakageList` and `gstOnUnpaidEligiblePurchases` (dead after the change).

## 2026-12-11 — P2-T5b: risk from promises
- The rule is "≥ 2 broken and ≥ 50% of decided". The minimum of 2 keeps one bad week from flagging a new customer. The share keeps a customer who mostly keeps their word from being flagged. It is compared in integers (2 × broken ≥ decided), so there's no rounding at the edge.
- OPEN promises are neither broken nor kept.
- Legacy PROMISED follow-ups still count, so existing data doesn't drop out. Follow-ups with a logged promise are skipped via `_count.promises`.
- The risk service reuses `listPromises` with 180 days, so the dashboard and `/promises` can't disagree.

## 2026-12-11 — P2-T5a: promises [HUMAN GATE: migration]
- `PaymentPromise`, not `Promise`: Prisma would generate a type that shadows JavaScript's `Promise`.
- Kept/broken/open is computed, like overdue (ADR 0003). Receipts in the promise's window count, filling promises in due-date order so one receipt is never counted twice. Older promises from outside the 90-day list window are evaluated too, so they consume their receipts first.
- A follow-up marked "Promised" and its promise are written in one transaction. A refused promise throws a typed `Refused` error, which rolls back the follow-up.
- The authz guard caught a helper I had exported from a server-action file. That export would have been a public endpoint. It now lives in `app/promises/messages.ts`.
- Fixed in passing: the follow-up form's suggested date used `toISOString()`, which in India gives the previous day before 05:30.

## 2026-12-11 — P2-T4a: party fields [HUMAN GATE: migration]
- Split P2-T4. Part a: additive fields plus edit pages. Part b, Collector row scoping, changes authorisation, so it waits for the owner (AGENTS §6).
- GSTIN check character: the standard mod-36 check digit, verified against 4 published GSTINs before relying on it.
- `coveredBy43Bh` (plan C12) was deliberately left out. It would put a 43B(h) notion in the UI while R1–R3 are still `pending` CA review (AGENTS rule 14). Vendor hints say "recorded for later" and make no legal claim.
- Cross-review (Sonnet), no blockers. Fixed:
  - GSTINs without a PAN in the middle (e.g. UN bodies) are accepted when the check character matches. Length and character errors now have their own messages.
  - Agreed payment days need "written agreement: yes".
  - Credit days allow up to 3,650, so older records stay editable.
  - One shared `parseAmountInput` in `lib/money.ts` replaces three local copies and refuses "1e3" and amounts that would overflow.
- Customers and vendors had no edit path at all. Added edit pages that reuse the add form, with audited updates (`Customer`/`Vendor` added to the audited entities). Actions now use zod (`lib/validation/parties.ts`), replacing the old `formData.get` casts and the `console.error` call.

## 2026-12-11 — P2-T2c: adjustments and credit notes [HUMAN GATE: money]
- `applyEntry(current, kind, amount)` generalizes `applyAllocation` to all three ledger columns. One `settle()` path in the receipt service: lock, ledger, apply, write, cache, audit.
- New permission `receipt:adjust` (Owner, Accounts), as agreed with the owner.
- The static audit guard wants one `writeAudit` per write in the same file, so each create sits next to its own audit call rather than the shared helper auditing for it.
- Credit-note number: checked first for a clear message; a same-moment duplicate is caught by the unique index (P2002) and given the same message. Tested.
- Cross-review (Sonnet), no blockers. Fixed:
  - The new invoice-page box was nested inside Payment History.
  - The TDS-certificate placeholder was replaced with neutral text.
  - A write-off needs a confirmation tick.
  - Dates before the invoice date are refused.
  - Credit-note numbers are checked case-insensitively.
  - New tests: the refused duplicate leaves the invoice and audit log untouched, and the same-moment race rolls back the loser.
- Wording avoids any tax claim: "records the amount only; doesn't decide tax treatment".

## 2026-12-11 — P2-T2b: multi-invoice receipts and advances [HUMAN GATE: money]
- Split P2-T2's remaining screens into three parts to stay under ~400 lines: b (this: several invoices + on account), c (adjustments/credit notes, Owner/Accounts only), and reversal (needs an owner decision, probably a migration).
- Pure rules are in `lib/domain/receivables/allocation.ts`: oldest first by due date, then invoice date, then id, so the order is deterministic; checks for over-applying an invoice or the receipt. The service locks the receipt first, then the invoices in id order, so there's no deadlock cycle. Balances are read from the ledger, never the cache.
- "Oldest first" is worked out on the server: the browser does no money maths and no Decimal library is shipped to the client.
- Cross-review (Sonnet), no blockers. Fixed:
  - Oldest first now locks every invoice of the customer and decides which are open from the ledger, using grouped sums. A stale cache can no longer skip an invoice; tested by corrupting the cache.
  - Typed-amounts mode with every box blank, and oldest first with no unpaid invoices, are refused instead of silently becoming an advance.
  - Future receipt dates are refused.
  - The on-account list is capped at 1,000 rows.
  - The dashboard "Payment Collected" card now says it includes advances and links to Receipts.
  - New tests: Indian comma amounts, audit rows when applying an advance, and the single-invoice and multi-invoice paths racing.
- Integration tests race two people applying the same advance (only one succeeds) and two oldest-first receipts on the same invoices (no overpay; the second one's money stays on account).

## 2026-12-11 — P1-T7c: passwords [HUMAN GATE]
- Owner decisions: force a password change at first sign-in, end other sessions after a change, and show one sign-in error message. Sales keeps `receipt:record`.
- Branch `feat/P1-T7c-password-reset`. Two `User` columns. `authorize()` refuses everything except `account:password` while `mustChangePassword` is set, and pages redirect to `/settings/password`. The 5-minute re-check (`applyAccount`) now also reads the flags and revokes sessions whose `signedInAt` is before `passwordChangedAt`. Tokens from before this change have no `signedInAt` and count as older.
- The device that changes the password signs out on the client and signs in again. If that fails, the re-check revokes it anyway.
- Cross-review (Sonnet), no blockers. Fixed:
  - The error code in the redirect URL still told unknown email and wrong password apart. Now one code, `INVALID_CREDENTIALS`.
  - An unknown email answered about 100 ms faster than a known one. It now does a bcrypt compare against a dummy hash; measured timings now match.
  - Added a 5 s allowance for clock differences between servers in the revocation check.
- Squatting is only reduced: whoever signs in first with the temporary password sets the real one. A real fix needs an emailed link. BACKLOG updated, and the user will be asked before adding an email service.

## 2026-12-11 — P2-T2a: receivables ledger [HUMAN GATE]
- Owner decisions: keep cached balance (ledger is truth), write-off = PAID + WRITE_OFF adjustment, customer side first.
- Branch `feat/P2-T2a-ledger`. Tables Receipt/ReceiptAllocation/Adjustment/CreditNote; one service (`lib/services/receiptService.ts`) locks the invoice, recomputes from ledger sums, writes ledger + cache + audit. `addPayment` and `createInvoice` (opening amount) both use it.
- Migration moves PaymentEntry → Receipt (same id) + allocation; uncovered paidAmount → opening receipt. Pre-check caught a row I had damaged in the P2-T3 enum test (paid set to 0 with payments) — the check works on real-looking data.
- Rollback script copies receipts recorded after deploy back to PaymentEntry and refuses if adjustments/credit notes exist; tested round trip.
- Cross-review fixes: extra pre-checks (payment ≤ 0, paidAmount > total; both tested), stale-cache query in runbook, ledger refuses >2 decimals, zod on the payment form (mode list, empty text → null), guard test that only the receipt service updates an invoice, cross-company "not found" test.

## 2026-12-11 — P2-T3 part 2: status enum [HUMAN GATE]
- Branch: `feat/P2-T3-status-enum`. `Invoice.status`/`VendorInvoice.status` → enum `PaymentStatus` (UNPAID/PARTIAL/PAID). Migration hand-written: Prisma's diff would drop and re-add the columns; we cast in place (keeps data and indexes).
- Pre-check aborts on unknown values; stored OVERDUE rows converted from amounts. Tested abort, conversion, rollback → re-apply, no drift.
- Lesson: a rollback I wrote added a column default the original never had, and the re-apply then failed on the cast. The migration now drops any default first; the documented rollback adds none.
- Smoke test found `/cash-flow` returning 500 (`TENANT_CONTEXT_MISSING`) — it called `getDashboardData` without the company since P1-T4b. Fixed; `orgId` is now required so the compiler catches it.

## 2026-12-11 — P1-T7b: team management [HUMAN GATE]
- Branch: `feat/P1-T7b-team-management`. `/settings` hub (was a dead sidebar link), `/settings/team`, `/settings/password`.
- Rules pure in `lib/auth/team.ts`; actions lock `Membership` rows of the org (`FOR UPDATE`) so concurrent demotions can't leave zero Owners (integration test races two Owners). Membership/User aren't tenant models, so every query filters `organizationId` explicitly; cross-org attempts return NOT_A_MEMBER (tested).
- Existing accounts (email match, case-insensitive) keep their password; only the membership is added. Temporary password is bcrypt-hashed; audit rows hold the membership only (test asserts no password or hash in the audit).
- Cross-review fixes: one neutral "added" message (no account probing), "No change" on same role, 72-byte bcrypt limit; squatting & password-change-session risks logged in BACKLOG.
- New permissions `team:manage` (Owner), `account:password` (all roles; VIEWER test adjusted: own password isn't business data). `Membership` added to audited entities.
- No forced password change at first sign-in (would need a migration); the add-person message tells the Owner to ask for a change. BACKLOG.

## 2026-12-11 — P1-T7a: sessions + login rate limit [HUMAN GATE]
- Owner replied "continue" to the P1-T7 plan question; taken as approval of the plan as written (7-day sessions, 5-minute re-check, DB-backed rate limit, invites with temporary password). Split: 7a (this), 7b (user management). Sales keeps `receipt:record` until the owner answers.
- `lib/auth/session-refresh.ts` (pure), `lib/auth/login-limit.ts` (pure + HMAC), `lib/db/login-failures.ts`, `findMembershipRole` in `lib/db/users.ts`, wiring in `lib/authOptions.ts`, login message.
- Migration `20261211140000_login_rate_limit`; app role SELECT/INSERT/DELETE; rollback → re-apply tested.
- Integration tests call the real credentials `authorize` and `jwt`/`session` callbacks as the app role. One test first failed because `now()` in a `timestamp without time zone` column is local (IST) time; shifted relative to the stored value instead. Worth remembering: DB `now()` ≠ Prisma's UTC writes on this machine.
- E2E on production build: 5 wrong → `TOO_MANY_ATTEMPTS` even with the right password; other users unaffected; logs show reason codes only.
- BACKLOG: user-not-found vs wrong-password messages reveal accounts (needs a wording decision); secret rotation note.
- Cross-review (Sonnet): no blockers. Fixed the real issue it found: count-then-insert let parallel guesses all pass; now insert-then-count (at most 5 per window even in parallel; test with 10 concurrent). Also: unknown errors sent to the browser as `UNEXPECTED` only (NextAuth echoes the message in the URL); membership lookup memoised per request; ADR states per-request cost, XFF trust, revoked-stays-revoked.

## 2026-12-11 — P2-T1 part 2: dashboard formulas
- Branch: `feat/P2-T1-domain-part2`. Pure refactor; behaviour kept on purpose (P2-T6 changes the metrics, with compliance wording).
- `summarizeGst`, `gstInUnpaidSales`, `gstOnUnpaidEligiblePurchases`, `splitAtToday`. Dashboard service now loads data and calls them.
- Found: `tests/unit/gst-kpis.test.ts` defined its own `calculateGstKpiSummary` and tested that — production code was untested. Replaced.
- Verified identical output: built `dev` and the branch against the same seeded DB and diffed every ₹ figure on `/dashboard` and `/cash-flow` for 4 date ranges (120 values).
- Cross-review (Sonnet): no blockers, equivalence confirmed formula by formula. Added precision and boundary tests, renamed `Range` → `PeriodRange`, doc note that labels aren't an ITC determination.
- P2-T1 closed; `gstAnalyticsService` (rate mix, trend) left for P2-T6, which removes the rate mix.

## 2026-12-11 — P2-T3 part 1: one overdue rule
- Branch: `feat/P2-T3-overdue-rule`. No schema change (the enum migration is part 2, gated).
- Replaced the server-time copies (`today.setHours(0,0,0,0)`, `new Date(dueDate) < today`, `Number(outstanding) > 0`) at 10+ call sites in 9 files with `todayIST()` + `isOverdue` (imported as `isBillOverdue` where pages had a local `isOverdue`). Prisma filters use `dueDate < todayIST()`; works because due dates are stored at 00:00 UTC.
- The guard test first found 4 more files than the BACKLOG listed (follow-ups, follow-up action, payables queue, vendors).
- Cross-review (Sonnet): no blockers. Fixed: follow-ups page `inv.dueDate < today` and server-time "days overdue" in the WhatsApp reminder text → domain functions; guard widened (`dueDate < today`, `new Date().getTime() - …dueDate`); seed no longer stores `OVERDUE`. BACKLOG: other server-local-midnight uses that aren't overdue checks.

## 2026-12-11 — P2-T1: Domain layer, part 1
- Branch: `feat/P2-T1-domain-layer`. Not gated (refactor); started while P1-T7 waits for the owner's OK (auth change).
- Moved: `lib/utils/invoice.ts` → `lib/domain/gst/calculate.ts` (dropped the `@prisma/client` type import); `lib/utils/aging.ts` → `lib/domain/receivables/aging.ts` (explicit `today`, calendar days, `isOverdue`); risk rule out of `lib/analytics/customerRisk.ts` into `lib/domain/receivables/risk.ts`, loader now `lib/services/customerRiskService.ts`.
- Found while moving: dashboard summed aging buckets and top defaulters with `toNumber()` floats; vendor overdue used `new Date() > dueDate` (UTC time-of-day). Both fixed.
- ESLint: `lib/domain/**` may not import `@prisma/*`, `@/lib/db/*`, `next*`, `react` (verified with a probe file).
- Kept the dashboard JSON contract (numbers) unchanged; conversion happens only at the edge.
- Deferred to part 2: payables/cashflow/GST service formulas; configurable risk thresholds (BACKLOG).
- Cross-review (Sonnet): no blockers. Documented + tested the broken-promise boundary change (promise dated today not broken yet); noted vendor "due today" fix; BACKLOG: `setDate` in invoice action, seed times. List-page/export overdue copies stay for P2-T3 (already in BACKLOG).

## 2026-12-11 — PX-T1: Pilot script
- Branch: `feat/PX-T1-pilot-script`. Throwaway tool in `tools/pilot/`, no DB, per PLAYBOOK §6b; brought forward by plan revision F.
- Reused: `lib/money.ts` (Decimal, Indian amount parsing, `formatINR`), ExcelJS, jsPDF + jspdf-autotable, zod. No new dependencies (`tsx` via `npx`, like `db:seed`).
- Added calendar-date helpers to `lib/utils/date.ts` (dates as 00:00 UTC; "today" = IST date; Tally `1-Apr-26` format; never guesses mm/dd). The Phase 3 importer can reuse them.
- Simplified D4b with one lag for all customers (an outstanding export has no payment history); conservative series = slower lag. No legal clocks in the PDF: compliance rules are still CA-pending.
- Added an explicit "new sales not included" assumption after the sample plan showed later weeks always going negative.
- No real Tally export available yet; fixtures are synthetic, built to Tally's Bills Receivable layout. **Risk:** real exports may differ (merged headers, separate Dr/Cr columns). First real file will tell.
- Tests: 16 unit. Verified CSV and xlsx (date and formula cells) end to end; checked the PDF renders on one page.
- Cross-review (Sonnet): no blockers. Fixed the two silent-wrong-number risks: header matching now honours alias priority (`Pending Amount` beats an original `Amount` column), and an unreadable date/overdue cell skips the row with a reason instead of falling back to an estimate. Also: opening/closing balance and sub-total rows ignored, "+N more" rows with amounts under each table, estimated due dates stated in assumptions, commitments reject negative amounts, `--slow-lag ≥ --lag`, `--bank=-50000` documented for overdrafts, extra gitignore patterns. 21 pilot tests.

## 2026-12-11 — P1-T6: Audit log [HUMAN GATE]
- Branch: `feat/P1-T6-audit-log`. Owner asked to proceed autonomously through the plan.
- Migration `20261211080000_audit_log`: `AuditLog` + enum `AuditAction`, strict RLS policy, app role `INSERT, SELECT` only (P1-T4b default privileges had granted UPDATE/DELETE; revoked). Payment FKs `CASCADE` → `RESTRICT` (plan revision C). Generated with `prisma migrate diff` (no shadow-DB rights locally). Rollback → re-apply tested.
- `lib/audit.ts`: explicit `writeAudit(tx, …)`; money serialised as exact strings; validation throws on programmer error (missing before/after). Chose explicit calls + a static guard test over a Prisma extension or DB triggers (ADR 0010).
- Payments: moved validation inside the transaction behind `SELECT … FOR UPDATE`, formula extracted to `lib/domain/settlement.ts`. Closes the BACKLOG race item early (was planned for P2-T2). Integration test fires two payments concurrently: exactly one succeeds.
- `/audit` page (Owner only, new permission `audit:view`), sidebar "System" group.
- Tests: 305 unit, 56 integration. Guard test proven to fail when a `writeAudit` is removed. E2E on production build: OWNER 200, ACCOUNTS → /no-access, signed out → /login.
- Logged to BACKLOG: audit retention; payment reversal flow needed now that deletes are restricted.
- Cross-review (Sonnet): no blockers. Applied: settlement starts from stored `paidAmount` (opening paid amount was being dropped — pre-existing bug), `console.error` → `logger.error` + `errorMeta` (name/code only) in 4 actions, try/catch on payment transactions, ADR 0010 states org-delete purge and guard limits. BACKLOG: zod for payment free-text fields; one-off data check for bills hit by the old bug.

## 2026-12-10 — P1-T5: Permissions (merged into dev)
- Branch: `feat/P1-T5-permissions`. Owner asked to proceed autonomously.
- Finding: no role was enforced anywhere. Every page, action and export was open to every signed-in user; README and API docs claimed otherwise.
- `lib/auth/permissions.ts` (pure): 5 roles × 23 permissions, `can()`, `homePathFor()`. `lib/auth/guard.ts`: `authorize()` returns a typed result + tenant client; `requirePagePermission()` redirects to `/login` or `/no-access`. Replaced 20 ad-hoc `getServerSession()` + `getSessionTenant()` blocks in pages, 8 in actions, and the export route's own session code (removed code > added).
- Decisions: SALES keeps receipt recording (matches the existing documented matrix); VIEWER is read-only with all exports (CA use case); COLLECTOR row scoping deferred to P2-T4 as planned; `User.role` made nullable rather than dropped (no drop in the same release as the replacement).
- Migration `20261210150000_membership_role_enum`: pre-check aborts on unknown role values; tested with real text roles, with a bad role, rollback → re-apply.
- Verified end to end on a production build against `cashflow_app` with curl sign-ins per role (OWNER/SALES/COLLECTOR/VIEWER/signed out); denials logged without PII.
- Tests: 262 unit (permission matrix 115 cases, guard, static authz scan proven to fail when a check is removed), 44 integration.
- Cross-review of P1-T4b (Sonnet): no blocking issues; follow-ups applied in a separate commit on this branch.
- Cross-review of P1-T5 (Sonnet): no blocking issues. Applied: create/payment/export buttons hidden when the role can't use them (no dead-end clicks), roles guide corrected (Collector sees all customers until P2-T4; 30-day sessions), guard test now rejects non-`async function` exports in action files. Logged to BACKLOG: session length/role revocation (**high**, before customers), Collector read-all until P2-T4, regex guard limits. Open product question for the owner: should Sales record payments?

## 2026-12-10 — P1-T4b: Tenancy hardening (merged into dev) [HUMAN GATE]
- Branch: `feat/P1-T4b-tenancy-hardening`. Plan approved in conversation; production DB confirmed as Supabase.
- Migration `20261210120000_tenancy_hardening`: runtime role `cashflow_app` (no superuser/owner/BYPASSRLS, password set per environment), strict policies on all 9 tenant tables (unset tenant → zero rows), 4 missing policies added, Supabase `anon`/`authenticated` revoked from `public`.
- `lib/db/tenant.ts`: 14 duplicated handlers → one op→mode table; adds `upsert`, `createManyAndReturn`, `updateManyAndReturn`; rejects moving rows across orgs; sets `app.current_org` on every tenant-model query (batch `[set_config, query]`); parameterised `set_config`.
- **Bug found by the new real-DB tests:** `withTenantTransaction` threw `base.$extends is not a function` on every call since P1-T3, so recording customer and vendor payments was broken. In-memory mocks hid it. Fixed by extending before opening the transaction; regression tests added.
- Login: removed `org_default_001` and `user.role` fallbacks (`lib/auth/membership.ts`, oldest membership wins), `NO_MEMBERSHIP` message, logger instead of console.
- Env: `MIGRATION_DATABASE_URL` for migrations and seed. `db:seed` was broken on clean machines (`tsx` missing) → `npx --yes tsx`.
- Verified on a throwaway PostgreSQL 16 with a **non-superuser** owner (Supabase-like): full migration history from zero, seed (119 invoices), app role sees 0 rows raw / 119 via tenant client / 0 for another org; rollback SQL tested atomically and re-applied; dropping one policy fails 5 integration tests.
- Quality gates: typecheck clean, lint 0 errors, 90 unit tests, 41 integration tests.
- Merged into dev at the owner's request without a PR or a different-model cross-review (gh CLI unavailable). Still to do: Supabase production setup (runbook) before the next production deploy; switch local `.env` to the two URLs.

## 2026-12-10 — Plan review before P1-T5; plan revised (no code changes)
- Full review of code against PROGRESS/DEVLOG claims. Quality gates green (typecheck clean, lint 0 errors / 193 warnings, 73/73 tests).
- Found: (1) `lib/authOptions.ts` still falls back to `org_default_001` for users without a membership — the BACKLOG item was closed in P1-T4 but the fallback only moved; (2) RLS is not effective: enabled on 9 tables but policies on only 5, policies allow all rows when `app.current_org` is unset, `app.current_org` is only set inside `withTenantTransaction`, and RLS is not forced for the table owner; (3) cross-tenant tests use an in-memory mock, not Postgres; tenant extension doesn't cover `upsert`/nested writes; (4) `docs/api/README.md` claims `requirePermission` and Zod validation that don't exist yet; (5) P1-T2..P1-T4 merged locally without PR/cross-review, `dev` not pushed, `main` 60 commits behind; (6) payment cascade deletes conflict with the planned audit log.
- Decisions (DEVELOPMENT_PLAN Part H1): A) insert **P1-T4b Tenancy hardening** [HUMAN GATE] before P1-T5; B) P1-T5 adds `Role` enum and drops `User.role`, COLLECTOR row scoping moves to P2-T4; C) P1-T6 changes payment cascades to `Restrict`; D) payment race + lint/console cleanup to BACKLOG; E) PRs + cross-review per task again, merge `dev` → `main` at Phase 1 exit; F) PX-T1 pilot script brought forward to right after P1-T5 — schedule is ~5 weeks behind the playbook and week-12 go/no-go needs pilot evidence.
- Next: P1-T4b plan.

## 2026-10-25 — P1-T4: Move all data access to tenant client & cross-tenant tests (merged into dev)
- Branch: `feat/P1-T4-tenant-data-access`
- Eliminated all raw `prisma` imports across 24 feature files:
  - 13 React Server Component pages in `app/**` migrated to `getSessionTenant()`.
  - 8 mutation server actions migrated to `getSessionTenant()` / `withTenantTransaction()`.
  - Export API route handler `app/api/export/route.ts` migrated to `getTenantClient(session.user.organizationId)`.
  - Services and analytics (`customerService.ts`, `expenseCategoryService.ts`, `dashboardService.ts`, `gstAnalyticsService.ts`, `customerRisk.ts`) migrated to accept/resolve `orgId` and query through `getTenantClient(orgId)`.
- Introduced ergonomic tenant helper `getSessionTenant()` in `lib/db/tenant.ts` providing typed Prisma client extension scoped to the caller's session organization. Hardened session resolution to strictly require active `organizationId` with zero fallbacks.
- Wrapped transaction operations in `withTenantTransaction` to automatically provide a tenant-scoped client (`tenantTx`) with PostgreSQL RLS `app.current_org` active.
- Encapsulated NextAuth user and membership lookups into `lib/db/users.ts` (`findUserWithMembershipsByEmail`), strictly confining raw `prisma` usage to `lib/db/`.
- Configured ESLint rule `no-restricted-imports` in `eslint.config.mjs` prohibiting `@/lib/db/prisma` outside `lib/db/`.
- Added automated repository-wide guard test `tests/unit/tenancy-import-guard.test.ts` ensuring zero raw prisma imports outside `lib/db/`.
- Created comprehensive cross-tenant test suite in `tests/unit/cross-tenant.test.ts` (5 test cases) asserting complete data partitioning between Org A and Org B across customers, invoices, payments, vendors, and aggregate calculations (`_sum`), and verifying rejection of cross-tenant contamination.
- Quality gates: `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm test` (11 test files, 73 tests passing), `npm run format:check` (all files clean), `npm run build` (21/21 routes compiled successfully).

## 2026-10-22 — P1-T3: Tenancy foundation (in review) [HUMAN GATE]
- Branch: `feat/P1-T3-tenancy-foundation`
- Established multi-tenancy core architecture: added `Organization` and `Membership` models, and linked all 9 domain data models (`Customer`, `Invoice`, `FollowUp`, `PaymentEntry`, `Vendor`, `ExpenseCategory`, `Expense`, `VendorInvoice`, `VendorPayment`) with foreign keys and compound indexes starting with `organizationId`.
- Implemented `lib/db/tenant.ts` providing Prisma Client extension (`createTenantClient` / `getTenantClient`), `withTenant` context via Node.js `AsyncLocalStorage`, and `withTenantTransaction` executing `SET LOCAL app.current_org = '<orgId>'` for database-level RLS.
- Generated migration `20261022203000_tenancy_foundation` following the safe 3-phase pattern: add nullable column -> backfill existing rows & users into default organization `org_default_001` -> enforce NOT NULL + compound indexes + PostgreSQL Row-Level Security (RLS) policies.
- Documented safety review and reversible rollback SQL in `docs/runbooks/migrations.md`.
- Authored ADR 0001 (`docs/adr/0001-tenancy-multitenant-architecture.md`) documenting the two-tier multi-tenancy isolation strategy (Prisma extension + PostgreSQL RLS).
- Updated NextAuth `jwt` and `session` callbacks in `lib/authOptions.ts` and `types/next-auth.d.ts` to populate `session.user.organizationId` and `session.user.role` from the active membership.
- Updated `prisma/seed.ts` to be fully tenant-aware, creating default organization and memberships.
- Added comprehensive unit test suite in `tests/unit/tenancy.test.ts` (7 tests covering query injection, context isolation, cross-tenant contamination detection). All 63 test suite tests passing.
- Quality gates: `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm test` (63/63 passing).

## 2026-10-18 — P1-T2: Move money columns to Decimal (merged into dev) [HUMAN GATE]
- Migrated 11 financial database columns across 5 tables (`Invoice`, `PaymentEntry`, `Expense`, `VendorInvoice`, `VendorPayment`) from IEEE-754 `Float` (`DoublePrecision`) to PostgreSQL `DECIMAL(14,2)`.
- Generated and safely applied migration `20261018093500_money_columns_to_decimal`. Documented safety review and reversible rollback steps in `docs/runbooks/migrations.md`.
- Rewrote `calculateGstAmounts` in `lib/utils/invoice.ts` with pure `Decimal` math and statutory residual balancing (`tax = gross - base` for inclusive amounts), guaranteeing zero penny drift.
- Refactored all mutation server actions (`invoices/actions.ts`, `invoices/[id]/payment/actions.ts`, `vendor-invoices/actions.ts`, `vendor-invoices/[id]/payment/actions.ts`, `expenses/actions.ts`) to use `lib/money.ts` helpers (`d`, `add`, `sub`, `roundHalfUp2`, `gt`, `isZero`).
- Refactored analytics and services (`dashboardService.ts`, `gstAnalyticsService.ts`, `customerRisk.ts`, `export/route.ts`) to calculate with Decimal precision and format outputs with `formatINR`.
- Fixed UI list views across invoices, vendor invoices, payables queue, customers, and vendors to eliminate JavaScript Decimal string concatenation and object equality bugs, standardizing on `formatINR`.
- Updated `prisma/seed.ts` to use Decimal values and avoid `parseFloat`, while preserving documented demo accounts.
- Added unit test suite `tests/unit/decimal-migration.test.ts` (5 tests) and updated `tests/unit/gst-calculation.test.ts` (7 tests) and `tests/unit/gst-kpis.test.ts` (4 tests) — all 56 tests passing.
- Quality gates: `npm run typecheck`, `npm run lint` (0 errors), `npm test` (56/56), and `npm run build` (21/21 routes) all green.

## 2026-10-11 — P1-T1: Money helpers & Decimal migration plan (merged into dev via PR #13)
- Implemented `lib/money.ts` providing pure Decimal arithmetic (`d`, `zero`, `add`, `sub`, `mul`, `div`, `pct`, `roundHalfUp2`, `roundBankers2`, `allocate`, `eq`, `gt`, `gte`, `lt`, `lte`, `isZero`, `isPositive`, `isNegative`, `formatINR`). Zero new dependencies (reuses `Prisma.Decimal` backed by `decimal.js`).
- Addressed banking-grade financial rounding: unrounded intermediate calculations, round-half-up for Indian GST/statutory compliance, banker's round-half-to-even for banking reconciliation, zero-loss multi-part apportionment via largest-remainder algorithm (`allocate`), and residual tax balancing (`tax = gross - base`).
- Added full unit test suite `tests/unit/money.test.ts` (23 tests passing) validating exact precision, Indian comma parsing (`1,23,456.78`), 10,000-iteration accumulation drift, GST back-calculations, and INR formatting.
- Authored ADR 0002 (`docs/adr/0002-money-decimal-representation.md`) documenting money representation, rounding rules, and the P1-T2 migration roadmap (`Float -> Decimal(14,2)`).
## 2026-10-11 — Phase 0 Completion: P0-T3, P0-T4, P0-T5 (merged into dev via PR #12)
- P0-T3: Ported all 5 verification scripts into pure Vitest tests in `tests/unit/` (`gst-calculation.test.ts`, `invoice-validation.test.ts`, `gst-kpis.test.ts`). Deleted `scripts/`.
- P0-T4: Removed query logging from `lib/db/prisma.ts` (dev opt-in via `LOG_QUERIES=true`). Added structured logger `lib/logger.ts` with PII redaction. Added production guard to `prisma/seed.ts`. Moved credentials to `docs/dev-setup.md`. Replaced `db push` with `prisma migrate dev`. Confirmed 9 baseline migrations are up to date.
- P0-T5: Scaffolded documentation skeleton across `docs/architecture/`, `docs/domain/`, `docs/adr/`, `docs/api/`, `docs/user-guide/`, and `docs/runbooks/`. Added `docs/domain/glossary.md` and `docs/adr/template.md`.
- Quality gates: 23 unit tests passing, typecheck clean, lint clean (0 errors), prettier check clean, production build clean.

## 2026-10-11 — P0-T2: Tooling (merged into dev via PR #11)
- Installed `vitest` test runner, `zod` for boundary runtime validation, and `prettier` for code formatting. Documented in `docs/adr/0000-tooling-dependencies.md`.
- Implemented `lib/env.ts` schema validation for environment variables and created `.env.example`.
- Added unit tests in `tests/unit/` (`smoke.test.ts`, `env.test.ts`) — 7 tests passing.
- Configured ESLint 9 rules in `eslint.config.mjs` and Prettier in `.prettierrc` / `.prettierignore`.
- Configured GitHub Actions CI workflow in `.github/workflows/ci.yml` (typecheck, lint, formatting, test, build).
- Verified `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, and `npm run build` pass cleanly.

## 2026-10-11 — P0-T1: Baseline snapshot (merged into dev via PR #10)
- Verified prototype build passes cleanly with `npm run build` (Next.js 16.1.4 Turbopack, React 19).
- Exported synthetic database baseline fixtures to `docs/fixtures/` (`baseline-seed.json` with 10 models, `baseline-seed.sql`).
- Confirmed git tag `v0-prototype` identifies the prototype baseline.
- Documented baseline release and feature set in `CHANGELOG.md` and `docs/fixtures/README.md`.

## 2026-10-10 — Project set-up
- Added the agent operating pack (AGENTS.md, .agent/, docs/).
- Decisions: solo developer in Antigravity; wedge = Weekly Cash Plan for Tally-based B2B manufacturers/traders; build foundation first, test demand with pilots in parallel.
- Next: P0-T1.
