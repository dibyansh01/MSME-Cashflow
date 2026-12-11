# 0003. Append-only audit log written in the same transaction

- **Date:** 2026-12-11
- **Status:** Accepted
- **Task:** P1-T6

## Context
AGENTS.md rule 8: every financial mutation writes an audit row (who, what, before/after, when) in the same DB transaction. Owners and their CAs need to trust that nobody quietly changed a bill or a payment. Until now there was no audit trail, and deleting an invoice cascaded silently to its payments.

## Decision
- One `AuditLog` table (tenant-scoped, RLS like other tables) with `entity`, `entityId`, `action` (`CREATE`/`UPDATE`/`DELETE`), `before`/`after` JSONB, `actorId`, `at`.
- Written explicitly by `writeAudit(tx, …)` (`lib/audit.ts`) inside the same `withTenantTransaction` as the change. If the audit insert fails, the change rolls back.
- **Append-only at the database:** the app role `cashflow_app` has `INSERT` and `SELECT` only; `UPDATE`/`DELETE`/`TRUNCATE` are revoked in the migration. Only the owner role (migrations) could alter history.
- Money in `before`/`after` is stored as exact decimal strings (`Decimal.toFixed()`), never JS numbers.
- `actorId` has no foreign key, so history survives a user being removed.
- Deleting an **Organization** (owner role only; no app feature does this) cascades to its audit rows. Intended: removing a tenant removes its data. Append-only applies to the app, not to tenant offboarding.
- Payment FKs changed `CASCADE` → `RESTRICT` so a bill with payments can't be deleted (and its payments vanish) without an audit trail.
- A static test (`tests/unit/audit-guard.test.ts`) catches the common mistakes: a `<client>.<moneyModel>.<write>(` call in `app/` or `lib/` that isn't on `tx`, or a file with fewer `writeAudit` calls than money writes. It is regex-based: it won't see writes through a destructured delegate or raw SQL, so reviews still check new money code.

### Alternatives considered
- *Prisma client extension that audits every write automatically:* invisible at the call site, can't see the actor without threading it through, hard to capture a meaningful `before`, and `createMany`/nested writes bypass it. Rejected for now; the static guard gives the same coverage with explicit code.
- *PostgreSQL triggers:* strongest guarantee, but the trigger doesn't know the app user (would need another `set_config`), and logic would live outside TypeScript tests. Revisit if non-app writers appear (imports via SQL, Tally sync jobs).
- *Separate audit service / third-party:* paid service, extra moving part; out of scope.

### Footprint & maintenance
No new dependencies. One table, two indexes. Growth ≈ 1–3 rows per money action; at pilot scale (hundreds of actions/month) negligible. Retention policy deferred to BACKLOG.

## Consequences
- New money-affecting actions must call `writeAudit`; the guard test enforces it for the known models (`Invoice`, `PaymentEntry`, `VendorInvoice`, `VendorPayment`, `Expense`). Add new money models to `AUDITED_ENTITIES` and the guard.
- Deleting a bill with payments now fails with a foreign-key error; a reverse-payment flow is needed before any delete UI is built.
- Owners see the log at `/audit` (permission `audit:view`, Owner only).
