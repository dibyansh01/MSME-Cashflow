# API & Route Handler Contracts

Specifications for server actions, route handlers, and export APIs.

## Conventions
- Server actions and route handlers enforce authentication via NextAuth session.
- All database operations enforce tenant scoping via `getSessionTenant()`, `getTenantClient(orgId)`, or `withTenant()` (`lib/db/tenant.ts`).
- Server-side role permissions enforced via `requirePermission(...)`.
- Input validation enforced at the boundary with Zod schemas.
- Responses return typed result objects; errors are plain and actionable.

## Route Handlers

### `GET /api/export`
- **Authentication:** Required (NextAuth session).
- **Authorization:** Active `organizationId` required on `session.user`.
- **Status Codes:**
  - `401 Unauthorized`: No active session.
  - `403 Forbidden`: Session has no active organization context.
  - `400 Bad Request`: Missing `type` or `entity` query parameters.
  - `200 OK`: File stream (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` or `application/pdf`).
- **Scoping:** All database queries across customers, invoices, follow-ups, vendors, expenses, and vendor invoices are strictly tenant-scoped to `session.user.organizationId`.

