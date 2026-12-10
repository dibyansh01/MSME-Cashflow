import { describe, it, expect } from "vitest";
import { selectActiveMembership } from "@/lib/auth/membership";

const m = (organizationId: string, role: string, iso: string) => ({
  organizationId,
  role,
  createdAt: new Date(iso),
});

describe("selectActiveMembership (P1-T4b: no default-org fallback)", () => {
  it("rejects a user with no memberships", () => {
    expect(selectActiveMembership([])).toEqual({ ok: false, error: "NO_MEMBERSHIP" });
  });

  it("rejects null/undefined memberships", () => {
    expect(selectActiveMembership(null)).toEqual({ ok: false, error: "NO_MEMBERSHIP" });
    expect(selectActiveMembership(undefined)).toEqual({ ok: false, error: "NO_MEMBERSHIP" });
  });

  it("never falls back to org_default_001", () => {
    const res = selectActiveMembership([]);
    expect(JSON.stringify(res)).not.toContain("org_default_001");
  });

  it("returns the only membership", () => {
    const only = m("org-1", "OWNER", "2026-10-01T00:00:00Z");
    expect(selectActiveMembership([only])).toEqual({ ok: true, membership: only });
  });

  it("picks the oldest membership regardless of input order", () => {
    const newer = m("org-new", "SALES", "2026-11-01T00:00:00Z");
    const older = m("org-old", "ACCOUNTS", "2026-09-01T00:00:00Z");
    const res = selectActiveMembership([newer, older]);
    expect(res.ok && res.membership.organizationId).toBe("org-old");
    expect(res.ok && res.membership.role).toBe("ACCOUNTS");
  });

  it("does not mutate the input array", () => {
    const list = [m("b", "SALES", "2026-11-01T00:00:00Z"), m("a", "OWNER", "2026-01-01T00:00:00Z")];
    selectActiveMembership(list);
    expect(list.map((x) => x.organizationId)).toEqual(["b", "a"]);
  });
});
