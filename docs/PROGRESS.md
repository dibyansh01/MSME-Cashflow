# PROGRESS.md — master checklist

Legend: `[ ]` not started · `[~]` in progress / in review · `[x]` done (merged + verified, with date) · `[-]` deliberately deferred
Task details live in `docs/DEVELOPMENT_PLAN.md`; **what changed in each task is in the Change log at the bottom**; schedule in `docs/ANTIGRAVITY_PLAYBOOK.md` §6. Update via `/implement` and `/end-of-day`.

**Current phase:** Phase 1

## Phase 0 — Baseline and safety (weeks 1–2) — COMPLETE
- [x] P0-T1 Baseline snapshot and tag (merged 2026-10-11)
- [x] P0-T2 Tooling: Vitest, lint/typecheck scripts, CI, env validation (merged 2026-10-11)
- [x] P0-T3 Port `scripts/` checks into Vitest tests (merged 2026-10-11)
- [x] P0-T4 Hygiene: remove query logging, demo creds, baseline migration **[HUMAN GATE]** (merged 2026-10-11)
- [x] P0-T5 Docs skeleton (`docs/` tree, glossary, ADR template) (merged 2026-10-11)

## Phase 1 — Foundation (weeks 1–5)
- [x] P1-T1 `lib/money.ts` + ADR (merged 2026-10-11)
- [x] P1-T2 Money columns → Decimal **[HUMAN GATE]** (merged 2026-10-18)
- [x] P1-T3 Tenancy foundation (Organization, Membership, tenant client, RLS) **[HUMAN GATE]** (merged 2026-10-22)
- [x] P1-T4 Move all data access to tenant client + cross-tenant tests (merged 2026-10-25)
- [x] P1-T4b Tenancy hardening: default-org fallback removed, RLS completed + enforced, real-Postgres cross-tenant tests **[HUMAN GATE]** (merged into dev 2026-12-10; cross-reviewed by Sonnet afterwards, no blockers, follow-ups merged with P1-T5; **Supabase production setup still pending**, see runbook)
- [x] P1-T5 Permissions map, server-side enforcement, export RBAC, `Role` enum (COLLECTOR row scoping → P2-T4) (merged into dev 2026-12-10; cross-reviewed by Sonnet, no blockers)
- [x] P1-T6 Audit log (+ payment cascades → `Restrict`) (merged into dev 2026-12-11; cross-reviewed by Sonnet, no blockers)
- [x] P1-T7 Auth hardening (do only: login rate-limit + invite users now; MFA/password-reset later at P6) **[HUMAN GATE]** — plan approved 2026-12-11; **P1-T7a** (sessions + rate limit) and **P1-T7b** (Owner manages the team, change password) and **P1-T7c** (first-sign-in password change, password change ends other sessions, one sign-in error message) done. MFA/password reset → P6
- [-] P1-T8 Onboarding shell (minimal empty states only)

**Phase 1 exit criteria (checked 2026-12-11):** all money Decimal ✅ · two orgs isolated by tests on real Postgres with RLS ✅ · audit log live ✅ (dev; production after Supabase setup) · permissions enforced server-side ✅ · docs + ADRs 0001–0003 ✅. **Still open before Phase 2:** P1-T7 slice (needs your OK: auth change), Supabase production setup (yours).

## Phase 2 — Domain correctness (weeks 6–8)
- [x] P2-T1 Domain layer extraction (`lib/domain/*`) (2026-12-11: gst, receivables, cashflow period, dashboard GST figures, lint guard; `gstAnalyticsService` rate-mix/trend left for P2-T6, which removes/reworks it)
- [~] P2-T2 Ledger upgrade: receipts, allocations, adjustments, credit notes **[HUMAN GATE]** — part a 2026-12-11 (ledger tables, history moved, payments write receipts; migration `20261211170000_receipt_ledger`, ADR 0012); **part b done** 2026-12-11 (one receipt across several invoices, advances on account, `/receipts`; no migration); **part c done** 2026-12-11 (TDS/discount/short-pay/write-off adjustments and credit notes, Owner/Accounts); reversal: waiting for your decision
- [x] P2-T3 Computed status (remove stored OVERDUE) — part 1 2026-12-11 (one overdue rule, India date, everywhere); part 2 2026-12-11 (status enum `PaymentStatus` without OVERDUE, migration `20261211150000_payment_status_enum`)
- [~] P2-T4 Party fields: GSTIN, credit limit, Udyam/MSE data, COLLECTOR row scoping — **part a done** 2026-12-11 (fields, edit pages; migration `20261211210000_party_fields`); part b (assign customers to a Collector, who then sees only those) waits for your OK: it changes who can see what
- [x] P2-T5 Customer-level promise-to-pay: done 2026-12-11. Part a: promises, computed status, follow-up link, `/promises`. Part b: customer risk from the broken-promise share.
- [~] P2-T6 Fix metrics: **part a done** 2026-12-11 (rename Net Cash, GST on unpaid sales C6, remove GST credit pending and rate mix, demote leakage). ITC 180-day clock waits for CA approval of rule R6 and moves to P4-T4.
- [-] P2-T7 Separate UI task (folded into each task's own PR). **P2-T7a** (2026-12-11): customer page and money on account in the customer list, closing the P2-T2b backlog item.

## Pilot script (throwaway; brought forward 2026-12-10: start right after P1-T5 or in parallel)
- [x] PX-T1 `tools/pilot/` script: Tally export → one-page Weekly Cash Plan PDF (3 days max) (merged into dev 2026-12-11; cross-reviewed by Sonnet, no blockers)

## Phase 3 — Import pipeline (weeks 9–11)
- [~] P3-T1 Import framework: **part a done** 2026-12-12 (batches, staging, preview, commit, rollback by batch, idempotent bill identity, outstanding-bills kinds; ADR 0005). **Part b (column choice, remembered per layout) done** 2026-12-12 (migration `import_mappings`). Left: the other file kinds (party master, bank balance), with real files.
- [ ] P3-T2 Parsers for Tally/Busy exports (needs real fixtures)
- [x] P3-T3 Party matching: done 2026-12-12 (exact → normalised → suggestions, never auto-joined; review list on the preview page; choice used at commit, audited)
- [x] P3-T4 Import UI: **part a done** 2026-12-12 (upload, preview with filters, import, discard, undo, error CSV, empty state with Tally steps; Owner/Accounts). **Part b done** 2026-12-12: the column-choosing step.
- [-] P3-T5 LLM-assisted mapping

## ⛔ Week-12 GO / NO-GO review (see playbook §6c) — [x] decision recorded in DEVLOG: **GO**, owner, 2026-12-28

## Phase 4 — Cash engine (weeks 12–17)
- [x] P4-T1 Bank balance + commitments: **done** 2026-12-28 (bank balances per account, cash today with staleness, recurring commitments with next due date; migration `cash_position`). Hiding the old expense cost-accounting screens (plan A2) moves to P4-T9 navigation, where you decide what goes.
- [x] P4-T2 Customer payment-behaviour metrics: **done** 2026-12-28 (median / slow-case days after due, trend, promise reliability, sample size, with segment → company → default fallbacks; shown as **How they pay** on the customer page). Computed on demand; a stored copy refreshed by a job waits for the scheduler (P4-T8) and only if needed.
- [x] P4-T3 Forecast v1: **done** 2026-12-28 (13 weekly buckets from cash today; expected receipts from customer behaviour and trusted promises; careful line on slow-case lags; vendor bills and commitments; first shortfall week, worst gap, assumptions; `/forecast` page). Not yet: backtest on real history, safety balance setting, per-bill pay dates (BACKLOG).
- [ ] P4-T4 Obligation clocks (43B(h), 180-day ITC) + year-end report **[HUMAN GATE: CA review]**
- [ ] P4-T5 Payables prioritisation
- [ ] P4-T6 Insight rules (5)
- [ ] P4-T7 Weekly Cash Plan (PDF + web)
- [ ] P4-T8 Job scheduler
- [ ] P4-T9 "This week" home page and simplified navigation

## Phase 5 — Messaging (weeks 18–20)
- [ ] P5-T1 WhatsApp account + templates (human)
- [ ] P5-T2 Messaging abstraction + logging **[HUMAN GATE before real sends]**
- [ ] P5-T3 Reminder cadence
- [-] P5-T4 Reply capture

## Phase 6 — Product readiness (weeks 21–24)
- [ ] P6-T1 Billing (manual invoicing first)
- [ ] P6-T2 Operations: backups + tested restore, monitoring, staging
- [ ] P6-T3 Security review
- [ ] P6-T4 User docs (Hindi/English quick-start)
- [ ] P6-T5 Performance (50k invoices)
- [ ] P6-T6 Legal: terms, privacy, DPA, DPDP check (human)

---

## Human track (you do these; agents can't)
- [ ] H0 Push `dev` to origin; from P1-T4b on, one PR per task with cross-review by a different model; merge `dev` → `main` at Phase 1 exit *(added 2026-12-10)*
- [ ] H1 Book 15 conversations (CAs, Tally partners, owners) — week 1–2
- [ ] H2 Collect 5 real Tally/Busy exports, anonymised — before P3-T2
- [ ] H3 CA reviews `docs/domain/compliance-rules.md` — before P4-T4
- [ ] H4 Recruit 8–10 pilot firms; deliver Weekly Plan every Monday for 4 weeks — from week 4
- [ ] H5 Record pilot results (opens, actions, ₹ collected) in DEVLOG — weekly
- [ ] H6 Mystery-shop CredFlow, Recordent, Zoho Books Premium, Accountune — month 1
- [ ] H7 Create WhatsApp Business account and templates — before P5-T2
- [ ] H8 Payment gateway/billing account, domain, hosting — before P6-T1
- [x] H9 Week-12 go/no-go decision — **GO** (owner, 2026-12-28)

---

## Change log (latest first): what each task changed, in plain language

### 2026-12-28: P4-T3 13-week cash forecast
- **What you get:** a **Cash Forecast** page (menu): cash at the end of each of the next 13 weeks, an *expected* and a *careful* line on a chart and in a table, the first week cash runs short with the amount and the worst gap, and a plain list of what it assumes. Warns when the bank balance is missing or older than 7 days.
- **Rules** with a hand-computed worked example: `docs/domain/forecast.md` (Forecast v1). Guide: `docs/user-guide/forecast.md`.
- **Changed:** `lib/domain/cashflow/forecast.ts` (new, pure), `lib/services/forecastService.ts` (new), `app/forecast/` (page + chart, reusing Recharts), menu link. No migration.
- **Tests:** unit 562 (+9: golden 13-week example, receipt-date rules, promises over invoices, empty data, assumptions), integration 180 (+2: stored rows end to end, company isolation). Build OK; `/forecast` checked in the production build.
- **Cross-review (Sonnet):** 1 blocker fixed: money on account (advances) was counted twice (in the bank and as a coming receipt); now set against invoices first. Also fixed: careful line never earlier than expected for promised money; banner shows an earlier careful shortfall and never says "all fine" without a fresh balance; commitments due since the balance date are counted; promise naming a closed invoice not moved to others; assumptions say how many customers use their own history vs an assumption; integration test on a fixed date. Tests now unit 567, integration 180.
- **Left for later (BACKLOG):** backtest against "pay on due date" (needs a pilot's history), safety balance setting, choosing a bill's pay date, legal clocks (CA review).

### 2026-12-28: P4-T2 Customer payment behaviour
- **What you get:** each customer page has a **How they pay / भुगतान का तरीका** card: "Usually 10 days late · slow case 25 days late · Paying slower lately", what it is based on, and promises kept. The cash forecast (P4-T3, next) uses the same numbers.
- **Rules** (worked example in `docs/domain/forecast.md`): fully paid invoices of the last 12 months, judged by the last receipt; write-offs and amounts paid before the app are left out. Fewer than 3 → same-segment customers, then all customers, then an assumption (+15 / +30 days).
- **Changed:** `lib/domain/receivables/behaviour.ts` (new, pure), `lib/services/behaviourService.ts` (new), customer page. No migration.
- **Tests:** unit 553 (+9), integration 178 (+2: what counts as a sample incl. TDS, segment pool, promise kept/broken, company isolation). Build OK; customer page checked in the browser build.
- **Cross-review (Sonnet):** no blockers. Fixed: trend no longer depends on row order when several invoices settle on one day; a customer with no history shows "Assumed …" instead of "Usually …"; promise counts say "logged promises, last 6 months"; no forecast claims before the forecast exists; promises evaluated on the same date as the rest.

### 2026-12-28: P4-T1 Bank balance and commitments (Phase 4 starts: GO decided by you)
**What you get:** the two things the 13-week forecast starts from. Sidebar → **Overview → Cash & Commitments**.
- **Bank balance:** enter what each bank account shows; tick *Overdrawn* for a CC/OD account. **Cash today** adds the latest balance of each account and warns when it is more than 7 days old. Example: HDFC ₹4,20,000 (27 Dec) and SBI CC overdrawn ₹1,50,000 (18 Dec) → ₹2,70,000 as on 18 Dec.
- **Commitments:** salary, rent, loan EMI, GST and TDS payments (once, weekly, monthly, quarterly or yearly, with an optional last date). The list shows each one's next due date; the card shows the total due in the next 13 weeks. Rent on the 31st falls on 28 Feb, then 31 Mar again.
- **Who:** Owner and Accounts enter and change; Viewer (your CA) sees; Sales and Collector don't. Every change is in the Audit Log.
- **Database:** migration `cash_position` (two new tables, additive, rollback tested). A database test caught that new tables were getting edit/delete rights by default; the migration now removes the rights that aren't needed. **Production now has 12 pending migrations.**
- **Checked:** 7 unit tests (month ends, leap years, long-ago starts, cash today) and 4 database tests.
- **Not in this task:** hiding the old expense category screens (plan A2) — that is a navigation change for P4-T9, and you'll be asked first.
- Cross-review (Sonnet): no blockers. Fixed: forms no longer clear on an error; account box pre-filled only when there is one account; **Remove account** for closed/mistyped accounts; editing a commitment must state active/stopped; "next 13 weeks" total now has one tested definition (today + 90 days, both ends). Docs explain that a correction needs the same or a later date.

### 2026-12-12: P3-T1b Choose and remember columns
**What you get:** files with unusual headings can be imported too.
- If the app can't recognise the headings (for example *Khata*, *Bakaya Rs*), it shows the first rows of your file right under the upload form. Pick the row with the headings, the **party** and **amount** columns, and any of bill no., bill date, due date, overdue days.
- **Remember these columns** (ticked by default): the next file with the same headings is read straight away, without asking.
- On a preview, **Upload again and choose the columns** lets you fix a wrong guess.
- Your file is still not stored; only the column choice is.
- **Database:** new migration `import_mappings` (one new table, additive; rollback tested). **Production now has 11 pending migrations**; the procedure in `docs/runbooks/migrations.md` covers them all.
- The preview tells you when it used columns you chose before.
- **Checked:** 7 unit tests and 4 database tests (asked when unknown, a bad choice asked again, remembered, reused, updated not duplicated, two saves at once, a data row never remembered, never shared with another company). Cross-reviewed by a second model; its fixes are in.

### 2026-12-12: P3-T3 Party matching
**What you get:** fewer duplicate customers when Tally spells a name differently from the app.
- On the import preview, **Check these names / नाम जाँचें** lists names that are close to one of your customers (or vendors). Example: the file says *Kaveri Builders*, the app has *M/s Kaveri Builders Pvt. Ltd.*
- For each, choose **Same as …** or **Create a new customer**, then Save. Nothing is joined unless you choose it, because joining two different firms would put one firm's bills on the other's account.
- It ignores M/s, Pvt Ltd/Limited, punctuation, Shree/Shri/Sri, Engg/Engineering and small spelling differences. Names that only share a word like "Enterprises" or "Traders" are not suggested.
- Undo of an import never removes the customer you matched to.
- Re-importing a file where the name is spelt differently doesn't double a bill: if the customer you matched already has that bill number, the line is skipped.
- Works with Hindi names too, and stays fast with thousands of customers.
- **Checked:** 10 unit tests (names that must *not* be suggested, Hindi names, speed) and 3 database tests (choose, change your mind, commit, undo; a matched customer deleted before commit stops the import; re-import under another spelling). Cross-reviewed by a second model; its fixes are in.

### 2026-12-12: P3-T4a Import screens
**What you get:** you can now load your Tally outstanding list yourself. Sidebar → **System → Import Data**.
- **Upload:** choose "What customers owe" or "What you owe vendors", the file, and the report date.
- **Preview:** every line is shown as Ready, Already imported, Skipped or To fix, with the total. Click a count to see only those lines. Download the lines that won't import as a CSV, fix them in Tally or Excel, and upload again.
- **Import / Discard / Undo:** Import creates the bills in one go, for example "Imported 9 bills (₹12,61,550.50), 4 new parties." Undo asks you to tick a box first, and refuses if a receipt or follow-up is already recorded.
- **Who:** Owner and Accounts only; Sales, Collector and Viewer are refused by the server.
- **Checked:** 12 database tests on the screens' actions (role refusals, another company's batch, double commit, discard, the CSV), 3 unit tests on the CSV's formula safety, and the pages were opened on a production build. Cross-reviewed by a second model; its fixes are in.
- **User guide:** `docs/user-guide/imports.md`.
- **Not yet:** choosing columns yourself when a file has unusual headings (comes with P3-T1b).

### 2026-12-12: P3-T1a Import framework
**What you get (behind the scenes for now):** the engine that will let an owner load their Tally outstanding list instead of typing invoices.
- **Preview first:** every line of the file is shown as Ready, Already imported, Skipped (advances) or Error, with the total.
- **Commit:** all bills and new customers or vendors are created in one go, and recorded in the audit log.
- **Undo:** the whole import can be rolled back as long as no receipt, follow-up or payment has been recorded against those bills.
- Uploading the same file twice never creates the same bill twice.
- Worked example (the sample file): 9 bills worth ₹12,61,550.50 are ready and 1 advance of ₹25,000 is skipped. The file's Grand Total of ₹12,36,550.50 is the difference.
- **Database:** new migration `import_framework`. It is additive, with rollback tested.
- **Production upgrade rehearsed:** all 10 pending migrations were run on a copy shaped like your Supabase database. Data was unchanged to the paisa, all 139 database tests passed, and both companies' screens loaded correctly. The procedure is in `docs/runbooks/migrations.md` → "Production upgrade". The real run on Supabase is waiting for your permission.
- **Tests:** 9 unit tests and 9 against a real database, covering bills without numbers and Windows-encoded CSVs.
- **Next:** the upload screen (P3-T4), so owners can use this.

### 2026-12-11: P2-T7a Customer page
**What you get:** one page per customer with everything you need before you call them.
- Click a name in **Customers** to see:
  - **Owes:** red when over their credit limit.
  - **Overdue.**
  - **On account:** money paid but not yet applied.
  - **Net:** what they really owe.
  - **Risk**, with broken promises shown as "2 of 5".
  - Their unpaid invoices, promises and last 10 receipts.
- **Buttons:** Record receipt and Log a promise. Hindi labels are shown on the key figures.
- The customer list now shows what each customer owes, and the amount on account when there is one.
- **No database change.**
- **Tests:**
  - 4 unit tests covering net, paid ahead, the credit-limit edges, and paise.
  - 1 test against a real database covering one customer's risk and on-account amounts, with another company's data hidden.

### 2026-12-11: P2-T6a Dashboard figures corrected
**What you get:** the dashboard no longer overstates or mislabels money.
- **Net cash movement** (was "Net Cash Position"): money received minus money paid out in the period. The real bank-balance position comes in Phase 4.
- **Net GST on Unpaid Sales** (was "GST Cash Blocked"): it subtracts the GST you marked eligible on purchases, then takes the share of sales still unpaid. Example: ₹720 net GST with half the sales unpaid shows ₹360 instead of ₹900.
- **Removed:**
  - "GST Credit Pending": its "unlocked by paying vendors" framing wasn't accurate.
  - The GST rate-mix chart.
- The leakage audit is now one line: **GST Not Marked Eligible**, with the top categories and vendors.
- GST labels no longer state tax rules ("claimable", "ITC", "liability", s.17(5)). They say "marked eligible", and estimates say to confirm with your CA.
- **Not done:** the 180-day ITC clock. Its rule (R6) is still waiting for CA review.
- **No database change.**
- **Tests:** 6 new unit tests covering the example, more input GST than output, nothing collected, no GST, the cap, and no rounding inside.

### 2026-12-11: P2-T5b Customer risk from promises
**What you get:** "High risk" now reflects whether a customer keeps their word, not just how many promises they broke.
- **High risk from promises:** the customer owes money, broke 2 or more promises, and broke at least half of the promises decided in the last 6 months.
- A customer who broke 2 but kept 3 is no longer flagged for promises alone.
- The dashboard shows broken promises as "2 of 5".
- Old follow-ups marked Promised still count, and nothing is counted twice.
- **No database change.**
- **Tests:**
  - 4 new unit tests covering the share, the 50% edge, owing nothing, no double counting, and the 180-day window.
  - 2 new tests against a real database.

### 2026-12-11: P2-T5a Promises to pay
**What you get:** when a customer says "I'll pay ₹50,000 by Friday", you log it once, and the app tells you whether they kept it.
- In a follow-up, choosing **Promised to Pay** now asks for the amount and the date, and saves a promise.
- The new **Promises** page has three tabs:
  - **Open:** to chase.
  - **Broken:** to escalate, with how much came in time.
  - **Kept:** for the record.
- You never mark a promise kept: it's worked out from receipts. One payment can't count for two promises.
- Fixed: the follow-up form suggested a date one day early in India.
- **Database:** new table via migration `20261211230000_payment_promises`, with company isolation (RLS) and rollback tested. Run it on Supabase after `party_fields`.
- **Tests:** 12 unit and 6 against a real database, covering kept, broken, open, refusals, another company, the Viewer refused, and a follow-up with a promise saved together or not at all. Pages checked on a production build.
- **Next:** P2-T5b, where customer risk uses these promises (broken-promise ratio).

### 2026-12-11: P2-T4a Customer and vendor details
**What you get:** GSTIN, credit limit and segment on customers; GSTIN and MSME details on vendors. You can finally **edit** a customer or vendor.
- **GSTIN** is checked as you save: a wrong length or a one-character typo is caught.
- **Vendor MSME details:** Udyam number, category from the certificate, written agreement yes/no and agreed payment days. These are recorded only for now; no legal payment deadline is worked out until your CA approves the rules.
  - I did **not** add the plan's "covered by 43B(h)" flag, because that rule is still awaiting CA review.
- Every add or edit is in the Audit Log.
- **Database:** new columns via migration `20261211210000_party_fields`. Existing data is untouched. Rollback tested. Run it on Supabase after `password_change_flags`.
- **Tests:** 7 unit (GSTIN/Udyam) and 7 against a real database (normalising, Indian number format, refusals, edit audit, another company's record, roles). Pages checked on a production build.
- **Next, needs your OK:** P2-T4b assigns customers to a Collector, so a Collector sees only their customers. It changes who can see what.

### 2026-12-11: P2-T2c TDS, discounts, write-offs and credit notes
**What you get:** when a customer deducts TDS, takes a discount, short-pays, or you give a credit note or write off the rest, the invoice shows the right balance instead of staying "partly paid" forever.
- On an invoice: **TDS / discount / write-off / credit note** (Owner and Accounts only).
- They lower what's owed but aren't cash, so "Collected" on the dashboard doesn't change.
- Every entry is listed on the invoice and in the Audit Log. Credit note numbers can't repeat within your company, even if two people save at the same moment.
- The app records amounts only; it doesn't decide tax treatment (no rule added to compliance-rules).
- **No database change.**
- **Tests:**
  - 4 unit and 6 against a real database, covering TDS clearing a bill, write-off limits, a credit note followed by a receipt, a duplicate number at the same moment, the other company's invoice, and Sales/Collector/Viewer refused;
  - checked on a production build.

### 2026-12-11: P2-T2b Receipts for several invoices, and advances
**What you get:** a customer's single NEFT payment for several bills can be recorded once, and an advance can be kept and used later.
- **Receipts** in the sidebar lists money received, with the total held on account at the top.
- **Record a receipt:**
  - choose the customer, enter the amount, then apply it oldest due first, type an amount per invoice, or keep it all as an advance;
  - the result says exactly what was applied and what is on account;
  - it never pays more than an invoice's balance.
- **Apply an advance later** from the receipt page.
- Sales can record receipts. As decided, reversals, adjustments and credit notes will be Owner/Accounts only.
- **No database change.**
- The dashboard's "Payment Collected" card now says it includes advances, and opens Receipts.
- **Tests:**
  - 12 unit and 12 against a real database, covering oldest first, typed amounts, advances, the other customer's invoice, the other company, Collector/Viewer refused, two people applying the same advance at the same moment (only one succeeds), and two receipts at the same moment (no overpayment), an out-of-date stored balance;
  - checked on a production build: all receipt pages 200 and no server errors.
- **Next:**
  - P2-T2c: TDS, discount and write-off adjustments and credit notes;
  - reversing a receipt, which needs your decision (see Open questions in STATE).

### 2026-12-11: P1-T7c Passwords
**What you get:** a temporary password you give a new staff member only works to set their own password, and changing a password signs out lost or shared devices.
- **First sign-in:** someone added at Settings → Team sees only **Change password** until they choose their own password. Every other page sends them there, and exports and actions are refused.
- **Change password** signs you out on this device straight away (sign in with the new password) and on your other devices within about 5 minutes.
- **Sign-in message:** "Email or password is incorrect." for both a wrong email and a wrong password, so nobody can test which emails have accounts.
- **Still open (BACKLOG, high):** the Owner who creates an account could set its password before the real person does. The full fix is an emailed set-password link, which needs an email service, so I'll ask you before adding one.
- **Database:** two new columns via migration `20261211190000_password_change_flags`. Existing users aren't affected. Rollback tested. Run it on Supabase after `receipt_ledger`.
- **Tests:** 6 unit and 2 against a real database. Checked on a production build: a temporary-password user was redirected to Change password from `/`, `/dashboard` and `/invoices`, and the export returned 403.

### 2026-12-11: P1-T7b Team management
**What you get:** you can add your staff and your CA yourself, and everyone can change their password.
- **Settings → Team** (Owner only): add a person with name, email, role and a temporary password; change anyone's role; remove access. Changes apply within 5 minutes.
- Safety rules: the company always keeps at least one Owner; you can't remove yourself; two Owners can't demote each other at the same moment. Every change is in the Audit Log ("Team member").
- Someone who already has an account (e.g. a CA serving several firms) keeps their own password when you add them.
- **Settings → Change password** for everyone. The sidebar's Settings link used to lead nowhere; now it opens these.
- No email service: you send the temporary password yourself (as agreed).
- Tests: 4 unit + 10 against a real database (incl. other company's people can't be touched, simultaneous demotion). Checked per role on a production build.

### 2026-12-11: P1-T7a Sign-in hardening
**What you get:** removing someone or changing their role now works within 5 minutes, and password guessing is stopped.
- Sign-ins last **7 days** (was 30). The app re-checks each signed-in user's company membership every 5 minutes: a removed user is sent to the login page; a changed role applies.
- **5 wrong passwords** for one email (or 20 from one network) within 15 minutes → sign-in paused for 15 minutes with a clear message. A correct sign-in resets the count.
- Failed attempts are stored only as scrambled codes (keyed hashes), never the email or IP.
- **Database:** new table via migration `20261211140000_login_rate_limit` (rollback tested). Run it on Supabase with the others.
- Tests: 7 unit + 9 against a real database (lockout, 15-minute window, per-network limit, hashes only, role change, removal). Checked end to end on a production build.
- Decision record: ADR 0011. Your choices from the plan: 7 days, 5 minutes, no email service.
- **Cross-review (Sonnet): no blockers.** Fixed: many guesses sent at the same instant could all get through the 5-attempt limit; now at most 5 do. Internal error details are no longer shown in the login URL.

### 2026-12-11: P2-T1 part 2 — dashboard GST and cash-flow formulas
**What you get:** no visible change (checked: 120 figures on the dashboard and cash-flow pages identical before and after); the formulas now have proper tests.
- Dashboard GST figures (collected, claimable, net payable, "cash blocked", "credit pending") and the actuals-vs-projection split moved to `lib/domain/gst/kpis.ts` and `lib/domain/cashflow/period.ts`.
- **Test gap closed:** the old GST KPI test checked its own copy of the formula, not the app's code. It now tests the real code.
- Formulas written down with examples: `docs/domain/dashboard-metrics.md`.
- **Cross-review (Sonnet): no blockers** (each formula checked as identical).

### 2026-12-11: P2-T3 part 1 — one "overdue" rule, India date, everywhere
**What you get:** every screen and every download agree on what is overdue, using the date in India.
- Invoices, vendor bills, customers, vendors, payables queue, follow-ups and the Excel/PDF exports all use the same rule (`isOverdue` in `lib/domain/receivables/aging.ts`) with today's India date. Before, each screen had its own copy using the server's clock (UTC): from midnight to 5:30 am India time, yesterday's bills weren't overdue yet, and a follow-up dated today could be refused as "in the past".
- Exports compared amounts as floating-point numbers for the overdue check; now exact.
- Vendors list no longer reads a stored "OVERDUE" status (the app never wrote it; the demo seed did, and now doesn't; ADR 0003).
- **Fixed (found in cross-review):** the WhatsApp reminder text on the follow-ups page counted "days overdue" with the server clock; now the India date.
- **Cross-review (Sonnet): no blockers.**
- Guard test fails if anyone brings back the old server-time pattern. 349 unit tests.
- Left for part 2 (needs your OK, database migration): turn `status` into a fixed list without `OVERDUE`.

### 2026-12-11: P2-T1 Domain layer, part 1
**What you get:** the business rules are now in one place with tests, and the dashboard uses India time.
- GST calculation, "is it overdue", aging buckets and customer risk now live in `lib/domain/` as plain functions with 21 new tests. Old copies deleted.
- **Bug fixed:** the dashboard decided "overdue" with the server's clock (UTC), so from midnight to 5:30 am India time, bills due yesterday didn't count as overdue. Now uses the India date.
- **Bug fixed:** aging-bucket and top-overdue-customer totals were added as floating-point numbers (could be off by paise). Now exact.
- Guard: the linter refuses database or framework code inside `lib/domain/`.
- Still to do in P2-T1 part 2: payables and cash-flow formulas from the dashboard and GST services (many will change in P2-T6 anyway). Invoice/vendor/customer list pages still have their own overdue check (P2-T3 replaces them).
- Docs: `docs/domain/receivables.md` (worked examples), README.
- **Cross-review (Sonnet): no blockers.** Documented one more small change: a payment promise dated today is no longer counted as broken until the day has passed.

### 2026-12-11: Phase 1 exit check (docs only)
- New ADR 0003 "Overdue is computed, never stored" (planned in Part B2, required by the Phase 1 exit criteria). Found the overdue rule copied in 5 places using server time instead of India time; fix scheduled in P2-T3.
- Audit-log ADR renumbered 0003 → **0010** (0001–0009 are reserved by the plan).

### 2026-12-11: PX-T1 Pilot script (Weekly Cash Plan PDF from Tally exports)
**What you get:** a way to start pilots this Monday, before the real importer exists.
- Run `npm run pilot:plan` with a firm's Tally **Bills Receivable** and **Bills Payable** exports (Excel or CSV) and today's bank balance. Out comes a one-page PDF: cash today, 13-week balance chart with the first short week, whom to chase, which bills are due, the assumptions behind it, and the disclaimer.
- Step-by-step for each pilot firm, and how the numbers are worked out: `tools/pilot/README.md`. Try it with the sample files in `tools/pilot/fixtures/`.
- Deliberately left out: 43B(h) and GST ITC deadlines (not CA-approved yet), new sales after today (the plan says so).
- Customer files go in `tools/pilot/data/`, which git ignores.
- Tests: 21 new (parsing Tally formats, plan maths with a hand-worked example, empty data, review regressions). 328 unit in total.
- **Cross-review (Sonnet): no blockers.** Fixed: wrong amount column when a sheet has both Amount and Pending Amount; unreadable dates now skip the row with a reason instead of being guessed; balance/sub-total rows ignored; tables say "+N more" with the amount.
- **Your part:** collect real exports from pilot firms; run the script each Monday; log opens/actions/₹ collected for the week-12 decision.

### 2026-12-11: P1-T6 Audit log
**What you get:** a tamper-proof record of every money change, and payments that can't overpay a bill.
- **Audit log:** creating an invoice, vendor bill or expense, and recording a customer or vendor payment, each writes a record of who did what and when, with the balance before and after for payments. Saved in the same step as the change, so there is never a change without its record.
- **Can't be edited:** the app's database login can only add and read audit records. Not even the Owner can change history from the app.
- **New page:** sidebar → System → **Audit Log** (Owner only). Accounts, Sales, Collector and Viewer are sent to "no access".
- **Bug fixed:** two people recording a payment on the same bill at once could take it below zero. The bill is now locked while a payment is saved; the second one is refused with the correct balance.
- **Safer deletes:** a bill that has payments can no longer be deleted (its payments used to disappear with it).
- **Bug fixed (found in cross-review):** an invoice or vendor bill entered as part-paid forgot the opening paid amount at the next payment. Fixed, with a regression test.
- **Cross-review (Sonnet): no blockers.** Also applied: errors logged without customer data, payment failures show a plain message, ADR wording made exact.
- **Database:** migration `20261211080000_audit_log`; rollback tested; runbook updated. Run it on Supabase with the rest when you do the production setup.
- **Tests:** 305 unit, 56 integration (incl. two simultaneous payments, app role can't edit/delete audit rows, other company can't see them). Verified on a production build: Owner opens `/audit`, Accounts is refused, signed-out goes to login.
- Files: `prisma/schema.prisma`, migration, `lib/audit.ts`, `lib/domain/settlement.ts`, 5 money actions, `app/audit/page.tsx`, `components/Sidebar.tsx`, `lib/auth/permissions.ts`, `lib/db/tenant.ts`, `lib/db/users.ts`, `lib/utils/date.ts`, tests, docs (ADR 0010, `docs/domain/settlement.md`, runbook, data model, roles, API, README).

### 2026-12-10: P1-T5 Permissions (merged into dev)
**What you get:** each person only sees and does what their job needs. Before this, every signed-in user could open every page and export every report.
- **Five roles:** Owner, Accounts, Sales, Collector (follow-ups only) and Viewer (read-only, e.g. your CA). See `docs/user-guide/roles.md`.
- **Checked on the server** for every page (20), every save action (8) and every export type (6). A guard test fails the build if a new page or action forgets the check.
- **Friendlier:** each role lands on its own home page, the menu shows only allowed sections, and a blocked user sees a plain "You don't have access to this page" screen.
- **Database:** roles are now a fixed list (enum) instead of free text. The old duplicate role on the user is retired (dropped in a later release).
- **Demo logins** for Collector and Viewer added to the seed.
- **Checked end to end:** production build against the restricted database role, signing in as each role (e.g. Sales is blocked from vendors and vendor exports; Viewer can see but not add expenses).
- **No dead-end buttons:** "+ New", "Add Payment", "Add Follow-up" and Export only appear for roles that can use them (checked on the real pages per role).
- **Tests:** 270 unit tests and 44 database tests. Reviewed by a second model: no blocking issues.
- **Your decision needed:** Sales can record payments received (as before). Say if only Accounts should.


### 2026-12-10: P1-T4b Tenancy hardening (merged into dev)
**What you get:** one business can no longer see another business's data, even if a bug slips into a query. The database itself now enforces it.
- **Database:** new migration makes the app connect as a restricted role (`cashflow_app`) and adds strict isolation rules to all 9 business tables. Previously the rules were switched off in practice.
- **Login:** a user who isn't part of any company is refused with a clear message, instead of being dropped into the default company.
- **Bug fixed:** recording a customer payment or a vendor payment was failing since P1-T3. It works again.
- **Supabase:** closes the default REST-API access that exposed the `User` table (password hashes).
- **Tests:** 90 unit tests plus 41 new tests against a real database (in CI from now on). Removing any isolation rule makes them fail.
- **You must do before production:** the 7 steps in `docs/runbooks/migrations.md` → "Production setup: app role on Supabase".
- Files: `lib/db/tenant.ts`, `lib/authOptions.ts`, `lib/auth/membership.ts` (new), `app/login/page.tsx`, migration, `prisma.config.ts`, `prisma/seed.ts`, `lib/env.ts`, `.env.example`, `docker-compose.yml`, `docker/initdb/`, CI, tests, docs.

### 2026-12-10: Plan review (docs only, commit `fdf7deb`)
- Inserted P1-T4b; narrowed P1-T5; P1-T6 adds payment `Restrict`; PX-T1 brought forward; PR + cross-review per task restored. See DEVELOPMENT_PLAN Part H1.

### 2026-10-25 and earlier
- P1-T4 tenant client everywhere · P1-T3 organizations and memberships · P1-T2 money as Decimal · P1-T1 money helpers · Phase 0 tooling, CI, logger, docs. Details in `docs/DEVLOG.md` and `CHANGELOG.md`.
