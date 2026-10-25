# Multi-Tenancy Architecture

> **Implemented in Phase 1 (P1-T3, P1-T4). Derived from ADR 0001.**

## Strategy
- **Shared PostgreSQL Database:** A single database with an `organizationId` foreign key column on every business model.
- **Tenant Root Entities:**
  - `Organization`: Represents tenant account (`id`, `name`, `gstin`, `timezone`).
  - `Membership`: Join table linking `User` to `Organization` with specific `role`.
- **Primary Isolation Layer (Application):**
  - Tenant-scoped Prisma client extension in `lib/db/tenant.ts`.
  - Automatically intercepts all CRUD operations across `TENANT_MODELS` to enforce `organizationId`.
  - Blocks cross-tenant contamination if conflicting tenant IDs are passed.
- **Defence-in-Depth Layer (Database RLS):**
  - PostgreSQL Row-Level Security (RLS) policies enabled on all 9 domain tables.
  - Transactions use `withTenantTransaction(orgId, fn)` to execute `SET LOCAL app.current_org = '<orgId>'`.
- **Session Identification:**
  - Tenant scope is derived exclusively from authenticated server session (`session.user.organizationId`), never accepted from client query params or request bodies.
  - Zero default fallback: unassigned sessions without an active `organizationId` throw an unauthorized error in `getSessionTenant()` / `getSessionOrgId()` and return HTTP 403 Forbidden on API endpoints.

## Code Conventions
```typescript
// 1. In Server Components, Server Actions, and Route Handlers:
import { getSessionTenant } from "@/lib/db/tenant";

const { db, orgId } = await getSessionTenant();
const customers = await db.customer.findMany(); // automatically includes where: { organizationId }

// 2. Using explicit tenant client with orgId:
import { getTenantClient } from "@/lib/db/tenant";

const db = getTenantClient(orgId);
const invoices = await db.invoice.findMany();

// 3. Using withTenant context:
import { withTenant, getTenantClient } from "@/lib/db/tenant";

await withTenant(orgId, async () => {
  const db = getTenantClient();
  const invoices = await db.invoice.findMany();
});

// 4. Transaction with PostgreSQL RLS & tenant extension:
import { withTenantTransaction } from "@/lib/db/tenant";

await withTenantTransaction(orgId, async (tx) => {
  // SET LOCAL app.current_org is active in Postgres and tx is a tenant-scoped client
  await tx.paymentEntry.create({ data: { ... } });
});
```

## Import Guard & Enforcement
- Raw `prisma` client (`@/lib/db/prisma`) is strictly prohibited outside `lib/db/`.
- Enforced at compile/lint time via ESLint `no-restricted-imports` rule in `eslint.config.mjs`.
- Verified at test/CI time via `tests/unit/tenancy-import-guard.test.ts` scanning the entire repository.
- User authentication lookups are encapsulated in `lib/db/users.ts`.
- Isolation verified by unit test suite in `tests/unit/cross-tenant.test.ts`.

