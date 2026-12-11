# API & Route Handler Contracts

Specifications for server actions, route handlers, and export APIs.

## Conventions
- **Authorization (P1-T5):** every server action and route handler starts with `authorize(permission)` from `lib/auth/guard.ts`; every page calls `requirePagePermission(permission)`. Both return a tenant-scoped client (`db`) for the session's organization. Role → permission map: `lib/auth/permissions.ts`; user-facing table: `docs/user-guide/roles.md`. `tests/unit/authz-guard.test.ts` fails CI if a page, action or route skips the check.
- **Denied requests:** server actions return `{ error: "Your role doesn't allow this. Ask your company's owner to change your access." }`; signed-out actions return `{ error: "Your session has ended. Please sign in again." }`. Pages redirect to `/login` (signed out) or `/no-access` (no permission).
- **Tenant scoping:** all data access goes through the tenant-scoped client (`lib/db/tenant.ts`); the organization always comes from the session, never from the request.
- **Input validation:** server actions still read `FormData` by hand; moving them to Zod schemas is tracked in `docs/BACKLOG.md`.
- Responses return typed result objects; errors are plain and actionable.

## Server actions
| Action | File | Permission |
|---|---|---|
| `createCustomer` | `app/customers/actions.ts` | `customer:create` |
| `createInvoice` | `app/invoices/actions.ts` | `invoice:create` |
| `addPayment` | `app/invoices/[id]/payment/actions.ts` | `receipt:record` |
| `createFollowUpAction` | `app/invoices/[id]/followup/actions.ts` | `followup:create` |
| `createVendor` | `app/vendors/actions.ts` | `vendor:create` |
| `createVendorInvoice` | `app/vendor-invoices/actions.ts` | `payable:create` |
| `addVendorPayment` | `app/vendor-invoices/[id]/payment/actions.ts` | `payable:pay` |
| `createExpense` | `app/expenses/actions.ts` | `expense:create` |

Every action above that creates an invoice, vendor bill, expense or payment writes `AuditLog` rows in the same transaction (`lib/audit.ts`); if the audit write fails, the change is rolled back. `addPayment` / `addVendorPayment` lock the bill (`SELECT … FOR UPDATE`) and validate the amount inside that transaction via `settlePayment` (`lib/domain/settlement.ts`); an amount above the outstanding balance returns `{ error }` and nothing is written. A static test (`tests/unit/audit-guard.test.ts`) fails if a money write in `app/` or `lib/` has no matching `writeAudit`.

## Pages
| Page | Permission |
|---|---|
| `/audit` | `audit:view` (Owner only) |

## Route Handlers

### `GET /api/export`
- **Authentication:** Required (NextAuth session).
- **Authorization:** one permission per `entity` (checked after the query is validated):
  | `entity` | Permission |
  |---|---|
  | `customers` | `export:customers` |
  | `invoices` | `export:invoices` |
  | `collection` | `export:collection` |
  | `vendors` | `export:vendors` |
  | `expenses` | `export:expenses` |
  | `vendor-invoices` (alias `supplier-invoices`) | `export:vendor-invoices` |
- **Status Codes:**
  - `400 Bad Request`: missing `type` or `entity`, or unknown `entity`.
  - `401 Unauthorized`: no session or no active organization.
  - `403 Forbidden`: the role lacks the entity's export permission (e.g. SALES exporting vendors).
  - `200 OK`: file (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` or `application/pdf`).
- **Scoping:** all queries are tenant-scoped to `session.user.organizationId`.
