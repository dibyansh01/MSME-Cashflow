# 0001. Multi-Tenancy Architecture, Isolation Strategy & Enforcement Layers

- **Date:** 2026-10-22
- **Status:** Accepted
- **Task:** P1-T3 (Tenancy foundation)

## Context
MSME CashFlow serves owner-run Indian B2B manufacturers and traders. Financial data (customer lists, supplier invoices, sales turnover, bank commitments) is strictly confidential. A data leak across organizations would destroy customer trust and violate legal obligations under India's Digital Personal Data Protection (DPDP) Act.

The prototype was single-tenant without tenant identifiers. We require a multi-tenant architecture that:
1. Prevents any accidental cross-tenant data access across all API endpoints, server actions, and export jobs.
2. Supports tenant-scoped user permissions where a user can belong to an organization with a specific role.
3. Operates efficiently on standard PostgreSQL infrastructure without prohibitive database overhead.
4. Provides defense-in-depth: if an engineer writes a query omitting a tenant filter, the system must prevent data leakage.

## Decision

### 1. Partitioning Strategy: Shared Database with `organizationId` Discriminator
We adopt a shared-database, shared-schema architecture where every tenant-scoped table has a mandatory `organizationId` column.

- **Primary Entities:**
  - `Organization`: Represents the company tenant (`id`, `name`, `gstin`, `timezone`).
  - `Membership`: Associates a global `User` account with an `Organization` and assigns an organizational `Role` (`OWNER`, `ACCOUNTS`, `SALES`, `COLLECTOR`, `VIEWER`).
- **Domain Tables:** Every domain table (`Customer`, `Invoice`, `FollowUp`, `PaymentEntry`, `Vendor`, `ExpenseCategory`, `Expense`, `VendorInvoice`, `VendorPayment`, and future models) includes a non-null `organizationId` foreign key and compound index starting with `organizationId`.

### 2. Two-Tier Isolation: Client Extension + PostgreSQL Row-Level Security (RLS)

1. **Primary Control (Application Layer):**
   - Implemented via Prisma Client Extension in `lib/db/tenant.ts` (`createTenantClient(orgId)` / `getTenantClient()`).
   - Automatically intercepts and injects `organizationId` into `where` criteria (`findMany`, `findFirst`, `update`, `delete`, `count`, etc.) and `data` objects (`create`, `createMany`).
   - Automatically detects and rejects cross-tenant contamination (throws `TENANT_CROSS_CONTAMINATION_DETECTED` if a query attempts to query or insert an `organizationId` different from the client's scope).
   - Async context propagation via `withTenant(orgId, fn)` and `AsyncLocalStorage`.

2. **Defense-in-Depth (Database Layer via RLS):**
   - PostgreSQL Row-Level Security policies are enabled across all domain tables.
   - For transactional contexts, `withTenantTransaction(orgId, fn)` issues `SET LOCAL app.current_org = '<orgId>'`.
   - Postgres policies enforce `USING ("organizationId" = current_setting('app.current_org', true))` directly at the engine level, protecting against raw SQL errors.

### 3. Session Integration
- The tenant identifier is NEVER accepted from request bodies or client headers.
- It is resolved strictly on the server from authenticated NextAuth session tokens:
  - `session.user.organizationId`
  - `session.user.role`

### Alternatives Considered
- **Database-per-tenant:** Complete isolation, but prohibitively high connection pool overhead and complex migration orchestration across hundreds of MSME tenants.
- **Schema-per-tenant:** Postgres schemas per tenant increase migration complexity, query compilation overhead, and make tenant-aggregated reporting very costly.
- **Application-only manual `where` filtering:** Highly error-prone; a single developer forgetting `where: { organizationId }` causes catastrophic cross-tenant leakage.

### Footprint & Maintenance
- No new external runtime dependencies; uses standard Node.js `node:async_hooks` (`AsyncLocalStorage`) and Prisma Client Extension hooks (`$extends`).
- PostgreSQL native RLS is zero extra cost and standard across cloud Postgres providers (Supabase, AWS RDS, Neon).

## Consequences
- Every database query in feature code must use `getTenantClient()` or `withTenant()`.
- Raw Prisma client usage (`prisma.<model>`) is prohibited outside `lib/db/` (enforced via tests in P1-T3 and lint/grep in P1-T4).
- Tests must explicitly test cross-tenant isolation (Org A cannot read/write Org B data).

## Amendment 1 (2026-12-10, P1-T4b): making the RLS layer effective

**Context.** A review found the RLS layer did not protect anything: (a) the app connected as the table owner, and locally as a superuser, and both bypass RLS; (b) policies allowed every row when `app.current_org` was unset; (c) 4 of 9 tenant tables had no policy; (d) `app.current_org` was set only inside `withTenantTransaction`, never on reads; (e) login fell back to `org_default_001` for users with no membership. A real-database test also showed `withTenantTransaction` threw on every call (an interactive-transaction client has no `$extends`).

**Decisions.**
1. **Two database roles.** The app runs as `cashflow_app` (not superuser, owns no tables, no `BYPASSRLS`), from `DATABASE_URL`. Migrations and the seed run as the owner from `MIGRATION_DATABASE_URL`. No password is stored in a migration; each environment enables login by hand. *Rejected:* `FORCE ROW LEVEL SECURITY` with one role. Superusers ignore it, and every future data-backfill migration would have to set a tenant.
2. **Strict policies.** `USING` and `WITH CHECK` are `"organizationId" = current_setting('app.current_org', true)` on all 9 tenant tables. Unset tenant → zero rows, no writes.
3. **Tenant set on every query.** The tenant client runs each tenant-model operation as a batch transaction `[set_config('app.current_org', $orgId, true), query]` (Prisma's documented RLS-extension pattern). Inside `withTenantTransaction` it is set once for the whole transaction. The org id is always a bind parameter. *Cost:* two extra statements per query; revisit in P6-T5.
4. **Extension coverage.** It handles `upsert`, `createManyAndReturn` and `updateManyAndReturn`, and rejects updates that move a row to another org. Nested relation writes are not rewritten by the extension; RLS `WITH CHECK` covers them.
5. **No default organization.** A user must have a membership to sign in; with several, the oldest is used.
6. **Supabase Data API.** `anon` and `authenticated` lose all access to `public` tables (the app doesn't use the Data API).

**Accepted risk.** `User`, `Membership` and `Organization` have no RLS, because login must read them before a tenant is known. `cashflow_app` can therefore read every user's password hash (bcrypt). Only server code reaches them, through `lib/db/`; revisit with the invite flow (P1-T7), e.g. a `SECURITY DEFINER` login function. A single tenant-model query costs four round trips (`BEGIN`, `set_config`, query, `COMMIT`); multi-query pages can share one `withTenantTransaction` if measurements (P6-T5) call for it.

**Verification.** `tests/integration/tenancy-rls.test.ts` runs as `cashflow_app` against real PostgreSQL. It covers raw SQL and the tenant client for all 9 tables, plus guard checks (RLS on, one strict policy per table, role can't bypass). Dropping any policy makes it fail.
