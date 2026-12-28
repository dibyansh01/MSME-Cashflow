import { describe, it, expect } from "vitest";
import {
  can,
  homePathFor,
  isRole,
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
  type Permission,
  type Role,
} from "@/lib/auth/permissions";

/**
 * The full permission matrix, written out by hand so any change to the role map
 * must be made twice (here and in lib/auth/permissions.ts) and is visible in review.
 * Columns: OWNER ACCOUNTS SALES COLLECTOR VIEWER
 */
const MATRIX: Record<Permission, [boolean, boolean, boolean, boolean, boolean]> = {
  "dashboard:view": [true, true, false, false, true],
  "cashflow:view": [true, true, false, false, true],
  "gst:view": [true, true, false, false, true],
  "customer:view": [true, true, true, true, true],
  "customer:create": [true, true, true, false, false],
  "invoice:view": [true, true, true, true, true],
  "invoice:create": [true, true, true, false, false],
  "receipt:record": [true, true, true, false, false],
  "receipt:adjust": [true, true, false, false, false],
  "followup:view": [true, true, true, true, true],
  "followup:create": [true, true, true, true, false],
  "vendor:view": [true, true, false, false, true],
  "vendor:create": [true, true, false, false, false],
  "payable:view": [true, true, false, false, true],
  "payable:create": [true, true, false, false, false],
  "payable:pay": [true, true, false, false, false],
  "expense:view": [true, true, false, false, true],
  "expense:create": [true, true, false, false, false],
  "export:customers": [true, true, true, false, true],
  "export:invoices": [true, true, true, false, true],
  "export:collection": [true, true, true, true, true],
  "export:vendors": [true, true, false, false, true],
  "export:expenses": [true, true, false, false, true],
  "export:vendor-invoices": [true, true, false, false, true],
  "data:import": [true, true, false, false, false],
  "cash:manage": [true, true, false, false, false],
  "audit:view": [true, false, false, false, false],
  "team:manage": [true, false, false, false, false],
  "account:password": [true, true, true, true, true],
};

const ORDER: Role[] = ["OWNER", "ACCOUNTS", "SALES", "COLLECTOR", "VIEWER"];

describe("permission matrix (P1-T5)", () => {
  it("covers every permission exactly", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...PERMISSIONS].sort());
    expect([...ROLES].sort()).toEqual([...ORDER].sort());
  });

  for (const permission of PERMISSIONS) {
    ORDER.forEach((role, i) => {
      const expected = MATRIX[permission][i];
      it(`${role} ${expected ? "can" : "cannot"} ${permission}`, () => {
        expect(can(role, permission)).toBe(expected);
      });
    });
  }

  it("SALES cannot export vendors, expenses or vendor invoices (acceptance criterion)", () => {
    expect(can("SALES", "export:vendors")).toBe(false);
    expect(can("SALES", "export:expenses")).toBe(false);
    expect(can("SALES", "export:vendor-invoices")).toBe(false);
  });

  it("VIEWER cannot change any business data (only their own password)", () => {
    const writes = PERMISSIONS.filter(
      (p) => !p.endsWith(":view") && !p.startsWith("export:") && p !== "account:password"
    );
    for (const p of writes) expect(can("VIEWER", p)).toBe(false);
  });

  it("role map has no duplicate entries", () => {
    for (const role of ROLES) {
      const list = ROLE_PERMISSIONS[role];
      expect(new Set(list).size).toBe(list.length);
    }
  });
});

describe("unknown roles get nothing", () => {
  it.each([undefined, null, "", "owner", "ADMIN", 42, {}])("can(%j, …) is false", (role) => {
    for (const p of PERMISSIONS) expect(can(role, p)).toBe(false);
  });

  it("isRole accepts only the five roles", () => {
    expect(ROLES.every((r) => isRole(r))).toBe(true);
    expect(isRole("owner")).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe("homePathFor", () => {
  it.each([
    ["OWNER", "/dashboard"],
    ["ACCOUNTS", "/dashboard"],
    ["VIEWER", "/dashboard"],
    ["SALES", "/followups"],
    ["COLLECTOR", "/followups"],
    ["UNKNOWN", "/no-access"],
  ])("%s lands on %s", (role, path) => {
    expect(homePathFor(role)).toBe(path);
  });
});
