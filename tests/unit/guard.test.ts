import { describe, it, expect, vi, beforeEach } from "vitest";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import {
  authorize,
  MUST_CHANGE_PASSWORD_MESSAGE,
  requirePagePermission,
  SESSION_EXPIRED_MESSAGE,
} from "@/lib/auth/guard";
import { DENIED_MESSAGE } from "@/lib/auth/permissions";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));
vi.mock("@/lib/db/tenant", () => ({
  getTenantClient: vi.fn((orgId: string) => ({ scopedTo: orgId })),
}));

// reason: test doubles for NextAuth sessions
const session = (role: string | undefined, organizationId: string | undefined = "org-1"): any => ({
  user: { id: "u1", email: "x@example.com", role, organizationId },
});

beforeEach(() => vi.mocked(getServerSession).mockReset());

describe("authorize (server actions and route handlers)", () => {
  it("returns 401 with a plain message when signed out", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect(await authorize("invoice:create")).toEqual({
      ok: false,
      status: 401,
      error: SESSION_EXPIRED_MESSAGE,
    });
  });

  it("returns 401 when the session has no organization", async () => {
    vi.mocked(getServerSession).mockResolvedValue(session("OWNER", ""));
    const r = await authorize("invoice:create");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status).toBe(401);
  });

  it("returns 403 when the role lacks the permission (SALES exporting vendors)", async () => {
    vi.mocked(getServerSession).mockResolvedValue(session("SALES"));
    expect(await authorize("export:vendors")).toEqual({
      ok: false,
      status: 403,
      error: DENIED_MESSAGE,
    });
  });

  it("returns 403 for an unknown role", async () => {
    vi.mocked(getServerSession).mockResolvedValue(session("ADMIN"));
    const r = await authorize("customer:view");
    expect(!r.ok && r.status).toBe(403);
  });

  it("returns a client scoped to the session's organization when allowed", async () => {
    vi.mocked(getServerSession).mockResolvedValue(session("ACCOUNTS", "org-42"));
    const r = await authorize("payable:pay");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.orgId).toBe("org-42");
      expect(r.role).toBe("ACCOUNTS");
      expect(r.db).toEqual({ scopedTo: "org-42" });
    }
  });
});

describe("requirePagePermission (pages)", () => {
  it("redirects signed-out users to /login", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    await expect(requirePagePermission("dashboard:view")).rejects.toThrow("REDIRECT:/login");
    expect(redirect).toHaveBeenCalledWith("/login");
  });

  it("redirects users without the permission to /no-access", async () => {
    vi.mocked(getServerSession).mockResolvedValue(session("COLLECTOR"));
    await expect(requirePagePermission("dashboard:view")).rejects.toThrow("REDIRECT:/no-access");
  });

  it("returns the context when allowed", async () => {
    vi.mocked(getServerSession).mockResolvedValue(session("VIEWER"));
    const r = await requirePagePermission("expense:view");
    expect(r.ok).toBe(true);
  });
});

describe("temporary password (P1-T7c)", () => {
  // reason: test double for a NextAuth session on a temporary password
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const temp = (role: string): any => ({
    user: { id: "u1", role, organizationId: "org-1", mustChangePassword: true },
  });

  it("refuses everything except changing the password, even for an Owner", async () => {
    vi.mocked(getServerSession).mockResolvedValue(temp("OWNER"));
    expect(await authorize("invoice:view")).toEqual({
      ok: false,
      status: 403,
      error: MUST_CHANGE_PASSWORD_MESSAGE,
      mustChangePassword: true,
    });
    expect((await authorize("account:password")).ok).toBe(true);
  });

  it("pages send the user to Change password", async () => {
    vi.mocked(getServerSession).mockResolvedValue(temp("SALES"));
    await expect(requirePagePermission("dashboard:view")).rejects.toThrow(
      "REDIRECT:/settings/password"
    );
  });
});
