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

## Code Conventions
```typescript
// 1. Using explicit tenant client:
import { getTenantClient } from "@/lib/db/tenant";

const db = getTenantClient(session.user.organizationId);
const customers = await db.customer.findMany(); // automatically includes where: { organizationId }

// 2. Using withTenant context:
import { withTenant, getTenantClient } from "@/lib/db/tenant";

await withTenant(session.user.organizationId, async () => {
  const db = getTenantClient();
  const invoices = await db.invoice.findMany();
});

// 3. Transaction with PostgreSQL RLS:
import { withTenantTransaction } from "@/lib/db/tenant";

await withTenantTransaction(session.user.organizationId, async (tx) => {
  // SET LOCAL app.current_org is active for this transaction
});
```
