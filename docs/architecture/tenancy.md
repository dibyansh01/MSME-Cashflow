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
  - The app connects as `cashflow_app` (`DATABASE_URL`): not a superuser, owns no tables, cannot bypass RLS. Migrations and the seed use the owner (`MIGRATION_DATABASE_URL`).
  - All 9 tenant tables have RLS enabled and one strict policy: `"organizationId" = current_setting('app.current_org', true)` for both reads (`USING`) and writes (`WITH CHECK`).
  - **No tenant set → zero rows and no writes.**
  - The tenant client sets `app.current_org` on **every** tenant-model query (batch transaction `[set_config, query]`). `withTenantTransaction` sets it once for the whole transaction.
  - Not covered by RLS (accepted, see ADR 0001 Amendment 1): `User`, `Membership`, `Organization`, which login needs before a tenant is known.
- **Session Identification:**
  - Tenant scope is derived exclusively from the authenticated server session (`session.user.organizationId`), never accepted from client query params or request bodies.
  - No default organization: a user with no `Membership` cannot sign in (`NO_MEMBERSHIP`). `getSessionTenant()` / `getSessionOrgId()` throw when the session has no `organizationId`; the export API returns 403.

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
  // app.current_org is set for the whole transaction and tx is a tenant-scoped client
  await tx.paymentEntry.create({ data: { ... } });
});
```

## Import Guard & Enforcement
- Raw `prisma` client (`@/lib/db/prisma`) is strictly prohibited outside `lib/db/`.
- Enforced at compile/lint time via ESLint `no-restricted-imports` rule in `eslint.config.mjs`.
- Verified at test/CI time via `tests/unit/tenancy-import-guard.test.ts` scanning the entire repository.
- User authentication lookups are encapsulated in `lib/db/users.ts`.
- Extension logic verified by unit tests (`tests/unit/tenancy.test.ts`, `tests/unit/cross-tenant.test.ts`).
- **Isolation proven against real PostgreSQL** as `cashflow_app` by `tests/integration/tenancy-rls.test.ts` (`npm run test:integration`; runs in CI). It fails if any table loses its policy.

