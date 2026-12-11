# 0003. Overdue is computed, never stored

- **Date:** 2026-12-11
- **Status:** Accepted (decision from DEVELOPMENT_PLAN Part B2). Implemented 2026-12-11: every read path (P2-T1/P2-T3 part 1); `status` is the enum `PaymentStatus` (`UNPAID`/`PARTIAL`/`PAID`) with no `OVERDUE` (P2-T3 part 2, migration `20261211150000_payment_status_enum`)
- **Task:** Phase 1 exit (record); P2-T3 (implement)

## Context
"Overdue" depends on today's date. A stored `OVERDUE` status is wrong from the first midnight after it is written unless a job rewrites it, and a missed job means wrong chase lists and wrong 43B(h)/ITC exposure. Today:
- `Invoice.status` is a free-text column whose comment allows `OVERDUE`, but no code writes it. Payments write only `UNPAID`/`PARTIAL`/`PAID` (`lib/domain/settlement.ts`).
- Overdue is already derived at read time (`outstanding > 0 and dueDate < today`) — but the rule is copied in at least five places (`app/invoices/page.tsx`, `app/vendor-invoices/page.tsx`, `app/customers/page.tsx`, `app/api/export/route.ts` twice), with `new Date()` (server time, not IST) as "today".

## Decision
- **Stored:** payment state only — `UNPAID`, `PARTIAL`, `PAID` (later `WRITTEN_OFF`). Never `OVERDUE`.
- **Computed:** `isOverdue(bill, today) = outstanding > 0 and dueDate < today`, where `today` is the **India calendar date** (`todayIST()` in `lib/utils/date.ts`). Days overdue = `diffDays(dueDate, today)`. One pure function in `lib/domain/receivables` (P2-T1/P2-T3); pages and exports call it; Prisma queries use `{ outstandingAmount: { gt: 0 }, dueDate: { lt: todayIST() } }`, which matches only because due dates are stored at 00:00 UTC of the chosen date.
- Display status = `OVERDUE` when overdue, else the stored payment state.

### Alternatives considered
- *Nightly job sets OVERDUE:* stale between runs, fails silently, and needs the job scheduler (Phase 4) first.
- *Database generated column / view:* `CURRENT_DATE` is not immutable, so a generated column isn't possible; a view hides the rule from TypeScript tests.

## Consequences
- P2-T3: replace the copies with the domain function; migration (or data check) that no row has `status = 'OVERDUE'`; make `status` an enum without `OVERDUE`; regression test around midnight IST (18:30 UTC).
- Filters "Overdue" in lists become a date condition, not a status match (already true today).
- Guard: `tests/unit/overdue-guard.test.ts` fails on `today.setHours(0,0,0,0)`, `new Date(…dueDate) <`, `dueDate < …today`, `new Date() > x.dueDate` and `new Date().getTime() - new Date(…dueDate)` in `app/`, `lib/` or `components/`. It is regex-based; other spellings can slip through, so reviews still check.
