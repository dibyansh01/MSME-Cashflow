/**
 * P1-T7b: team management and change-password through the real server actions, against
 * PostgreSQL as `cashflow_app` (audit rows, row locks, cross-company safety).
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth";
import { addTeamMember, changeTeamRole, removeTeamMember } from "@/app/settings/team/actions";
import { changePassword } from "@/app/settings/password/actions";
import { findSessionAccount } from "@/lib/db/users";
import { applyAccount } from "@/lib/auth/session-refresh";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const orgA = `it-team-a-${randomUUID()}`;
const orgB = `it-team-b-${randomUUID()}`;
const ownerA = `it-owner-a-${randomUUID()}`;
const owner2A = `it-owner2-a-${randomUUID()}`;
const memberB = `it-member-b-${randomUUID()}`;
const tag = randomUUID().slice(0, 8);
const createdEmails: string[] = [];
let owner: Client;

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
function signedInAs(
  userId: string,
  role: string,
  organizationId: string,
  mustChangePassword = false
) {
  // reason: minimal NextAuth session double
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(getServerSession).mockResolvedValue({
    user: { id: userId, role, organizationId, mustChangePassword },
  } as any);
}
const flagsOf = async (userId: string) =>
  (
    await owner.query(
      `SELECT "mustChangePassword", "passwordChangedAt" FROM "User" WHERE id = $1`,
      [userId]
    )
  ).rows[0];
async function addUser(id: string, email: string, password = "old-password") {
  await owner.query(`INSERT INTO "User" (id, name, email, password) VALUES ($1, $2, $3, $4)`, [
    id,
    `User ${id.slice(0, 12)}`,
    email,
    await bcrypt.hash(password, 4),
  ]);
}
async function addMembership(userId: string, org: string, role: string) {
  await owner.query(
    `INSERT INTO "Membership" (id, "organizationId", "userId", role) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), org, userId, role]
  );
}
const roleOf = async (userId: string, org: string) =>
  (
    await owner.query(
      `SELECT role FROM "Membership" WHERE "userId" = $1 AND "organizationId" = $2`,
      [userId, org]
    )
  ).rows[0]?.role ?? null;

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Team A'), ($2, 'Team B')`, [
    orgA,
    orgB,
  ]);
  await addUser(ownerA, `owner-a-${tag}@example.test`);
  await addUser(owner2A, `owner2-a-${tag}@example.test`);
  await addUser(memberB, `member-b-${tag}@example.test`);
  await addMembership(ownerA, orgA, "OWNER");
  await addMembership(memberB, orgB, "SALES");
});

beforeEach(() => signedInAs(ownerA, "OWNER", orgA));

afterAll(async () => {
  if (!owner) return;
  await owner.query(`DELETE FROM "AuditLog" WHERE "organizationId" IN ($1, $2)`, [orgA, orgB]);
  await owner.query(`DELETE FROM "Membership" WHERE "organizationId" IN ($1, $2)`, [orgA, orgB]);
  await owner.query(`DELETE FROM "User" WHERE id = ANY($1) OR email = ANY($2)`, [
    [ownerA, owner2A, memberB],
    createdEmails,
  ]);
  await owner.query(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [orgA, orgB]);
  await owner.end();
});

describe("add a person", () => {
  it("creates the account and membership, audited; the password is stored hashed and not in the audit", async () => {
    const email = `new-${tag}@example.test`;
    createdEmails.push(email);
    const res = await addTeamMember(
      {},
      form({ name: "New Person", email, role: "COLLECTOR", password: "temp-pass-1" })
    );
    expect(res.success).toBe(true);
    const { rows } = await owner.query(`SELECT id, password FROM "User" WHERE email = $1`, [email]);
    expect(await bcrypt.compare("temp-pass-1", rows[0].password)).toBe(true);
    expect((await flagsOf(rows[0].id)).mustChangePassword).toBe(true); // P1-T7c
    expect(await roleOf(rows[0].id, orgA)).toBe("COLLECTOR");
    const audit = await owner.query(
      `SELECT "actorId", action, after::text AS after FROM "AuditLog" WHERE "organizationId" = $1 AND entity = 'Membership'`,
      [orgA]
    );
    expect(audit.rows.some((r) => r.actorId === ownerA && r.action === "CREATE")).toBe(true);
    expect(audit.rows.map((r) => r.after).join("")).not.toContain("temp-pass-1");
    expect(audit.rows.map((r) => r.after).join("")).not.toContain(rows[0].password);
  });

  it("adding someone who already has an account keeps their own password", async () => {
    const res = await addTeamMember(
      {},
      form({
        name: "x",
        email: `MEMBER-B-${tag}@example.test`,
        role: "VIEWER",
        password: "ignored-123",
      })
    );
    expect(res.message).toMatch(/If they are new/); // same message either way: no account probing
    expect(await roleOf(memberB, orgA)).toBe("VIEWER");
    const { rows } = await owner.query(`SELECT password FROM "User" WHERE id = $1`, [memberB]);
    expect(await bcrypt.compare("old-password", rows[0].password)).toBe(true);
    expect((await flagsOf(memberB)).mustChangePassword).toBe(false); // their own password stays valid
    expect(await roleOf(memberB, orgB)).toBe("SALES"); // their other company is untouched
  });

  it("refuses a duplicate and invalid input", async () => {
    const dup = await addTeamMember(
      {},
      form({
        name: "x",
        email: `member-b-${tag}@example.test`,
        role: "SALES",
        password: "12345678",
      })
    );
    expect(dup.error).toMatch(/already in your team/);
    const short = await addTeamMember(
      {},
      form({ name: "x", email: `y-${tag}@example.test`, role: "SALES", password: "short" })
    );
    expect(short.error).toMatch(/at least 8/);
    const badRole = await addTeamMember(
      {},
      form({ name: "x", email: `y-${tag}@example.test`, role: "ADMIN", password: "12345678" })
    );
    expect(badRole.success).toBeFalsy();
  });

  it("only the Owner can manage the team", async () => {
    signedInAs(memberB, "ACCOUNTS", orgA);
    const res = await addTeamMember(
      {},
      form({ name: "x", email: `z-${tag}@example.test`, role: "OWNER", password: "12345678" })
    );
    expect(res.error).toMatch(/role doesn't allow/);
  });
});

describe("change role / remove", () => {
  it("the last Owner can't be demoted or removed; they can't remove themselves", async () => {
    expect((await changeTeamRole({}, form({ userId: ownerA, role: "VIEWER" }))).error).toMatch(
      /at least one Owner/
    );
    expect((await removeTeamMember({}, form({ userId: ownerA }))).error).toMatch(
      /can't remove yourself/
    );
    expect(await roleOf(ownerA, orgA)).toBe("OWNER");
  });

  it("changes a role with an audit row (before/after)", async () => {
    expect((await changeTeamRole({}, form({ userId: memberB, role: "ACCOUNTS" }))).success).toBe(
      true
    );
    expect(await roleOf(memberB, orgA)).toBe("ACCOUNTS");
    const { rows } = await owner.query(
      `SELECT before->>'role' AS b, after->>'role' AS a FROM "AuditLog"
        WHERE "organizationId" = $1 AND entity = 'Membership' AND action = 'UPDATE' ORDER BY at DESC LIMIT 1`,
      [orgA]
    );
    expect(rows[0]).toEqual({ b: "VIEWER", a: "ACCOUNTS" });
  });

  it("can't touch people in another company", async () => {
    signedInAs(memberB, "OWNER", orgB); // pretend B's member is an owner of B... and target A's owner
    expect((await changeTeamRole({}, form({ userId: ownerA, role: "VIEWER" }))).error).toMatch(
      /no longer in your team/
    );
    expect((await removeTeamMember({}, form({ userId: ownerA }))).error).toMatch(
      /no longer in your team/
    );
    expect(await roleOf(ownerA, orgA)).toBe("OWNER");
  });

  it("two Owners demoting each other at the same moment: one Owner always remains", async () => {
    await addMembership(owner2A, orgA, "OWNER");
    signedInAs(ownerA, "OWNER", orgA);
    const p1 = changeTeamRole({}, form({ userId: owner2A, role: "VIEWER" }));
    signedInAs(owner2A, "OWNER", orgA);
    const p2 = changeTeamRole({}, form({ userId: ownerA, role: "VIEWER" }));
    const results = await Promise.all([p1, p2]);
    expect(results.filter((r) => r.success).length).toBe(1);
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM "Membership" WHERE "organizationId" = $1 AND role = 'OWNER'`,
      [orgA]
    );
    expect(rows[0].n).toBe(1);
  });

  it("removes a member with an audit row", async () => {
    signedInAs(ownerA, "OWNER", orgA);
    const owners = await owner.query(
      `SELECT "userId" FROM "Membership" WHERE "organizationId" = $1 AND role = 'OWNER'`,
      [orgA]
    );
    const actor = owners.rows[0].userId;
    signedInAs(actor, "OWNER", orgA);
    expect((await removeTeamMember({}, form({ userId: memberB }))).success).toBe(true);
    expect(await roleOf(memberB, orgA)).toBeNull();
    expect(await roleOf(memberB, orgB)).toBe("SALES");
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1 AND entity = 'Membership' AND action = 'DELETE'`,
      [orgA]
    );
    expect(rows[0].n).toBe(1);
  });
});

describe("change password", () => {
  it("needs the current password; then the new one works", async () => {
    signedInAs(memberB, "SALES", orgB);
    const wrong = await changePassword(
      {},
      form({ current: "nope", next: "brand-new-1", confirm: "brand-new-1" })
    );
    expect(wrong.error).toMatch(/not correct/);
    const mismatch = await changePassword(
      {},
      form({ current: "old-password", next: "brand-new-1", confirm: "brand-new-2" })
    );
    expect(mismatch.error).toMatch(/don't match/);
    const ok = await changePassword(
      {},
      form({ current: "old-password", next: "brand-new-1", confirm: "brand-new-1" })
    );
    expect(ok.success).toBe(true);
    const { rows } = await owner.query(`SELECT password FROM "User" WHERE id = $1`, [memberB]);
    expect(await bcrypt.compare("brand-new-1", rows[0].password)).toBe(true);
    expect((await flagsOf(memberB)).passwordChangedAt).not.toBeNull(); // ends older sessions
  });
});

describe("temporary password (P1-T7c)", () => {
  it("only Change password works until the person chooses their own; then the flag clears", async () => {
    const email = `temp-${tag}@example.test`;
    createdEmails.push(email);
    await addTeamMember(
      {},
      form({ name: "Temp Person", email, role: "ACCOUNTS", password: "temp-pass-9" })
    );
    const { rows } = await owner.query(`SELECT id FROM "User" WHERE email = $1`, [email]);
    const id = rows[0].id;
    expect((await flagsOf(id)).mustChangePassword).toBe(true);

    signedInAs(id, "ACCOUNTS", orgA, true);
    const refused = await changeTeamRole({}, form({ userId: ownerA, role: "OWNER" }));
    expect(refused.error).toMatch(/Choose your own password first/);

    const ok = await changePassword(
      {},
      form({ current: "temp-pass-9", next: "my-own-pass-1", confirm: "my-own-pass-1" })
    );
    expect(ok.success).toBe(true);
    const after = await flagsOf(id);
    expect(after.mustChangePassword).toBe(false);
    expect(after.passwordChangedAt).not.toBeNull();
  });

  it("the session re-check reads the flags and ends sessions signed in before the change", async () => {
    const account = await findSessionAccount(memberB, orgB);
    expect(account?.role).toBe("SALES");
    expect(account?.passwordChangedAt).toBeInstanceOf(Date);
    const changedAt = account!.passwordChangedAt!.getTime();
    const state = { role: "SALES" as const, organizationId: orgB };
    expect(
      applyAccount({ ...state, signedInAt: changedAt - 60_000 }, account, changedAt + 1).revoked
    ).toBe(true);
    expect(
      applyAccount({ ...state, signedInAt: changedAt + 1 }, account, changedAt + 2).revoked
    ).toBeUndefined();
    expect(applyAccount(state, account, changedAt + 1).revoked).toBe(true); // token from before P1-T7c
    expect(await findSessionAccount(memberB, `no-such-org-${tag}`)).toBeNull();
  });
});
