/**
 * Role → permission map (P1-T5). Pure: no I/O, safe to import in client components.
 *
 * Server code enforces these with `authorize()` / `requirePagePermission()` from
 * `lib/auth/guard.ts`. Hiding UI with `can()` is convenience only, never security.
 */

export const ROLES = ["OWNER", "ACCOUNTS", "SALES", "COLLECTOR", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  // Overview
  "dashboard:view",
  "cashflow:view",
  "gst:view",
  // Cash in
  "customer:view",
  "customer:create",
  "invoice:view",
  "invoice:create",
  "receipt:record",
  // TDS / discount / short-pay / write-off adjustments and credit notes (P2-T2c): Owner, Accounts
  "receipt:adjust",
  "followup:view",
  "followup:create",
  // Cash out
  "vendor:view",
  "vendor:create",
  "payable:view",
  "payable:create",
  "payable:pay",
  "expense:view",
  "expense:create",
  // Exports (one per entity, checked inside the export route)
  "export:customers",
  "export:invoices",
  "export:collection",
  "export:vendors",
  "export:expenses",
  "export:vendor-invoices",
  // Data: import Tally/Busy files (P3-T4): Owner, Accounts
  "data:import",
  // Cash position (P4-T1): enter bank balances and commitments (salary, rent, EMI, tax).
  // Seeing them uses "cashflow:view". Owner, Accounts.
  "cash:manage",
  // Administration
  "audit:view",
  "team:manage",
  // Own account (every role)
  "account:password",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL_VIEW: Permission[] = [
  "dashboard:view",
  "cashflow:view",
  "gst:view",
  "customer:view",
  "invoice:view",
  "followup:view",
  "vendor:view",
  "payable:view",
  "expense:view",
];

const ALL_EXPORTS: Permission[] = [
  "export:customers",
  "export:invoices",
  "export:collection",
  "export:vendors",
  "export:expenses",
  "export:vendor-invoices",
];

/**
 * Who can do what. Documented for users in docs/user-guide/roles.md; any change here
 * must update that page and the matrix test in tests/unit/permissions.test.ts.
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  // Business owner: everything.
  OWNER: PERMISSIONS,
  // Accountant / accounts staff: everything operational (not the audit log or the team).
  ACCOUNTS: PERMISSIONS.filter((p) => p !== "audit:view" && p !== "team:manage"),
  // Sales: customers, invoices, receipts, follow-ups. No payables, expenses or company-wide finance.
  SALES: [
    "customer:view",
    "customer:create",
    "invoice:view",
    "invoice:create",
    "receipt:record",
    "followup:view",
    "followup:create",
    "export:customers",
    "export:invoices",
    "export:collection",
    "account:password",
  ],
  // Collector: works the follow-up queue. Row scoping to assigned customers arrives in P2-T4.
  COLLECTOR: [
    "customer:view",
    "invoice:view",
    "followup:view",
    "followup:create",
    "export:collection",
    "account:password",
  ],
  // Read-only (e.g. the company's CA): sees and exports everything, changes nothing.
  VIEWER: [...ALL_VIEW, ...ALL_EXPORTS, "account:password"],
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** True if `role` has `permission`. Unknown or missing roles have no permissions. */
export function can(role: unknown, permission: Permission): boolean {
  return isRole(role) && ROLE_PERMISSIONS[role].includes(permission);
}

/** Landing page for a role: the first page in this list the role may open. */
const HOME_PAGES: { path: string; permission: Permission }[] = [
  { path: "/dashboard", permission: "dashboard:view" },
  { path: "/followups", permission: "followup:view" },
  { path: "/invoices", permission: "invoice:view" },
];

export function homePathFor(role: unknown): string {
  return HOME_PAGES.find((p) => can(role, p.permission))?.path ?? "/no-access";
}

/** Plain-language message shown when a server action or export is refused. */
export const DENIED_MESSAGE =
  "Your role doesn't allow this. Ask your company's owner to change your access.";
