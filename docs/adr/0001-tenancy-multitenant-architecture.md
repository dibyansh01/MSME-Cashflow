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
