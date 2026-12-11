// P1-T7a: login rate-limit decisions and session re-check timing (pure parts).
import { describe, it, expect } from "vitest";
import {
  clientIp,
  isLoginBlocked,
  loginKey,
  MAX_FAILURES_PER_EMAIL,
  MAX_FAILURES_PER_IP,
} from "@/lib/auth/login-limit";
import {
  applyAccount,
  needsRecheck,
  ROLE_RECHECK_MS,
  CLOCK_SKEW_MS,
  signedInBeforePasswordChange,
} from "@/lib/auth/session-refresh";

describe("login rate limit", () => {
  it("counts include the current attempt: the 6th per email / 21st per IP is refused", () => {
    expect(MAX_FAILURES_PER_EMAIL).toBe(5);
    expect(MAX_FAILURES_PER_IP).toBe(20);
    expect(isLoginBlocked({ emailFailures: 5, ipFailures: 20 })).toBe(false);
    expect(isLoginBlocked({ emailFailures: 6, ipFailures: 0 })).toBe(true);
    expect(isLoginBlocked({ emailFailures: 0, ipFailures: 21 })).toBe(true);
  });

  it("hashes are keyed, case-insensitive for email, and separate per kind", () => {
    const a = loginKey("email", "Owner@Firm.in ", "s1");
    expect(a).toBe(loginKey("email", "owner@firm.in", "s1"));
    expect(a).not.toBe(loginKey("email", "owner@firm.in", "s2")); // secret matters
    expect(a).not.toBe(loginKey("ip", "owner@firm.in", "s1"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("owner");
  });

  it("client IP is the first X-Forwarded-For address", () => {
    expect(clientIp({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" })).toBe("203.0.113.5");
    expect(clientIp({ "x-forwarded-for": ["198.51.100.7"] })).toBe("198.51.100.7");
    expect(clientIp({})).toBeNull();
    expect(clientIp(undefined)).toBeNull();
  });
});

describe("session membership re-check", () => {
  const t0 = 1_000_000;
  const state = { role: "SALES" as const, organizationId: "org-1", checkedAt: t0 };
  const account = (
    role: "VIEWER" | "SALES",
    passwordChangedAt: Date | null = null,
    mustChangePassword = false
  ) => ({ role, passwordChangedAt, mustChangePassword });

  it("re-checks after 5 minutes, not before", () => {
    expect(needsRecheck(state, t0 + ROLE_RECHECK_MS - 1)).toBe(false);
    expect(needsRecheck(state, t0 + ROLE_RECHECK_MS)).toBe(true);
  });

  it("sessions from before P1-T7a (no checkedAt) are re-checked at once", () => {
    expect(needsRecheck({ role: "OWNER", organizationId: "org-1" }, t0)).toBe(true);
  });

  it("revoked or org-less sessions are not re-checked", () => {
    expect(needsRecheck({ ...state, revoked: true }, t0 + 10 * ROLE_RECHECK_MS)).toBe(false);
    expect(needsRecheck({ role: "OWNER" }, t0 + 10 * ROLE_RECHECK_MS)).toBe(false);
  });

  it("role change applies; removal revokes and drops the organization", () => {
    expect(applyAccount(state, account("VIEWER"), t0 + 1)).toEqual({
      role: "VIEWER",
      organizationId: "org-1",
      checkedAt: t0 + 1,
      mustChangePassword: false,
    });
    expect(applyAccount(state, null, t0 + 2)).toEqual({
      role: "SALES",
      organizationId: undefined,
      checkedAt: t0 + 2,
      revoked: true,
    });
  });
});

describe("password change ends older sessions (P1-T7c)", () => {
  const t0 = 2_000_000;
  const state = { role: "SALES" as const, organizationId: "org-1", checkedAt: t0, signedInAt: t0 };
  const acct = (changedAt: number | null, mustChangePassword = false) => ({
    role: "SALES" as const,
    passwordChangedAt: changedAt === null ? null : new Date(changedAt),
    mustChangePassword,
  });

  it("a change after sign-in revokes; a change before sign-in (or none) doesn't", () => {
    expect(applyAccount(state, acct(t0 + CLOCK_SKEW_MS + 1), t0 + 10).revoked).toBe(true);
    expect(applyAccount(state, acct(t0 - 1), t0 + 10).revoked).toBeUndefined();
    expect(applyAccount(state, acct(null), t0 + 10).revoked).toBeUndefined();
  });

  it("allows 5 s for server clock differences: a quick new sign-in is kept", () => {
    expect(CLOCK_SKEW_MS).toBe(5000);
    expect(signedInBeforePasswordChange(t0, new Date(t0))).toBe(false);
    expect(signedInBeforePasswordChange(t0, new Date(t0 + CLOCK_SKEW_MS))).toBe(false);
    expect(signedInBeforePasswordChange(t0, new Date(t0 + CLOCK_SKEW_MS + 1))).toBe(true);
  });

  it("sessions from before P1-T7c (no sign-in time) end once the password changes", () => {
    const { signedInAt: _omit, ...old } = state;
    void _omit;
    expect(applyAccount(old, acct(t0), t0 + 10).revoked).toBe(true);
    expect(applyAccount(old, acct(null), t0 + 10).revoked).toBeUndefined();
  });

  it("must-change-password follows the account", () => {
    expect(applyAccount(state, acct(null, true), t0 + 10).mustChangePassword).toBe(true);
    expect(
      applyAccount({ ...state, mustChangePassword: true }, acct(null, false), t0 + 10)
        .mustChangePassword
    ).toBe(false);
  });
});
