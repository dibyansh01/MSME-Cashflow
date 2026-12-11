// P1-T7b: team rules (always one Owner; no self-removal; no duplicates).
import { describe, it, expect } from "vitest";
import { checkAdd, checkRemoval, checkRoleChange, fitsBcrypt, type Member } from "@/lib/auth/team";

const team: Member[] = [
  { userId: "owner", role: "OWNER" },
  { userId: "acc", role: "ACCOUNTS" },
];

describe("team rules", () => {
  it("the only Owner can't be demoted; another Owner can be", () => {
    expect(checkRoleChange(team, "owner", "VIEWER")).toEqual({ ok: false, error: "LAST_OWNER" });
    expect(checkRoleChange(team, "owner", "OWNER")).toEqual({ ok: true });
    const two: Member[] = [...team, { userId: "owner2", role: "OWNER" }];
    expect(checkRoleChange(two, "owner", "VIEWER")).toEqual({ ok: true });
  });

  it("anyone else's role can change; unknown people are refused", () => {
    expect(checkRoleChange(team, "acc", "OWNER")).toEqual({ ok: true });
    expect(checkRoleChange(team, "ghost", "SALES")).toEqual({ ok: false, error: "NOT_A_MEMBER" });
  });

  it("removal: not yourself, not the last Owner, only members", () => {
    expect(checkRemoval(team, "owner", "owner")).toEqual({ ok: false, error: "SELF_REMOVE" });
    expect(checkRemoval(team, "acc", "owner")).toEqual({ ok: true });
    expect(checkRemoval(team, "ghost", "owner")).toEqual({ ok: false, error: "NOT_A_MEMBER" });
    // Two Owners: one may remove the other, but not the last one.
    const two: Member[] = [...team, { userId: "owner2", role: "OWNER" }];
    expect(checkRemoval(two, "owner2", "owner")).toEqual({ ok: true });
    expect(checkRemoval(team, "owner", "acc")).toEqual({ ok: false, error: "LAST_OWNER" });
  });

  it("adding: a new person or an account from elsewhere is fine; a current member is not", () => {
    expect(checkAdd(team, null)).toEqual({ ok: true });
    expect(checkAdd(team, "someone-else")).toEqual({ ok: true });
    expect(checkAdd(team, "acc")).toEqual({ ok: false, error: "ALREADY_A_MEMBER" });
  });
});

describe("fitsBcrypt", () => {
  it("counts bytes, not characters", () => {
    expect(fitsBcrypt("a".repeat(72))).toBe(true);
    expect(fitsBcrypt("a".repeat(73))).toBe(false);
    // "₹" is 3 bytes in UTF-8: 24 of them = 72 bytes, 25 = 75.
    expect(fitsBcrypt("₹".repeat(24))).toBe(true);
    expect(fitsBcrypt("₹".repeat(25))).toBe(false);
    expect(fitsBcrypt("")).toBe(true);
  });
});
