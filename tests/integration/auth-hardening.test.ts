/**
 * P1-T7a against PostgreSQL as `cashflow_app`: login rate limiting through the real NextAuth
 * credentials `authorize`, and the jwt callback revoking a removed member.
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { JWT } from "next-auth/jwt";
import { authOptions } from "@/lib/authOptions";
import { loginKey } from "@/lib/auth/login-limit";
import { ROLE_RECHECK_MS } from "@/lib/auth/session-refresh";

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const APP_URL = process.env.INTEGRATION_APP_URL!;
const org = `it-auth-${randomUUID()}`;
const userId = `it-user-${randomUUID()}`;
const email = `it-${randomUUID()}@example.test`;
const PASSWORD = "correct horse";

let owner: Client;

// reason: NextAuth's provider type hides `options.authorize`; this is the configured function.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const provider = authOptions.providers[0] as any;
const signIn = (password: string, ip = "203.0.113.9", who = email) =>
  provider.options.authorize(
    { email: who, password },
    { headers: { "x-forwarded-for": ip }, body: {}, query: {}, method: "POST" }
  );
const reason = (p: Promise<unknown>) =>
  p.then(
    () => "OK",
    (e: Error) => e.message
  );

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Auth org')`, [org]);
  await owner.query(
    `INSERT INTO "User" (id, name, email, password) VALUES ($1, 'Auth user', $2, $3)`,
    [userId, email, await bcrypt.hash(PASSWORD, 4)]
  );
  await owner.query(
    `INSERT INTO "Membership" (id, "organizationId", "userId", role) VALUES ($1, $2, $3, 'SALES')`,
    [randomUUID(), org, userId]
  );
});

beforeEach(async () => {
  await owner.query(`DELETE FROM "LoginFailure"`);
});

afterAll(async () => {
  if (!owner) return;
  await owner.query(`DELETE FROM "LoginFailure"`);
  await owner.query(`DELETE FROM "Membership" WHERE "userId" = $1`, [userId]);
  await owner.query(`DELETE FROM "User" WHERE id = $1`, [userId]);
  await owner.query(`DELETE FROM "Organization" WHERE id = $1`, [org]);
  await owner.end();
});

describe("login rate limit (real DB, app role)", () => {
  it("5 wrong passwords lock the account for 15 minutes, even with the right password", async () => {
    for (let i = 0; i < 5; i++) expect(await reason(signIn("wrong"))).toBe("INVALID_CREDENTIALS");
    expect(await reason(signIn(PASSWORD))).toBe("TOO_MANY_ATTEMPTS");
  });

  it("10 parallel wrong guesses: at most 5 reach the password check (no check-then-act race)", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => reason(signIn("wrong"))));
    expect(results.filter((r) => r === "INVALID_CREDENTIALS").length).toBeLessThanOrEqual(5);
    expect(results.filter((r) => r === "TOO_MANY_ATTEMPTS").length).toBeGreaterThanOrEqual(5);
    expect(await reason(signIn(PASSWORD))).toBe("TOO_MANY_ATTEMPTS");
  });

  it("unexpected errors reach the client only as UNEXPECTED (no raw error text)", async () => {
    // reason: an object that throws when read forces an internal error inside authorize
    const bad = {
      get email(): string {
        throw new Error("secret detail");
      },
      password: "x",
    };
    await expect(provider.options.authorize(bad, { headers: {} })).rejects.toThrow(/^UNEXPECTED$/);
  });

  it("failures older than 15 minutes don't count", async () => {
    for (let i = 0; i < 5; i++) await reason(signIn("wrong"));
    await owner.query(
      `UPDATE "LoginFailure" SET "createdAt" = "createdAt" - interval '16 minutes'`
    );
    expect(await reason(signIn(PASSWORD))).toBe("OK");
  });

  it("a successful sign-in clears that email's failures", async () => {
    for (let i = 0; i < 4; i++) await reason(signIn("wrong"));
    expect(await reason(signIn(PASSWORD))).toBe("OK");
    const { rows } = await owner.query(`SELECT count(*)::int AS n FROM "LoginFailure"`);
    expect(rows[0].n).toBe(0);
  });

  it("20 failures from one IP block every email from that IP (unknown emails count too)", async () => {
    for (let i = 0; i < 20; i++) {
      expect(await reason(signIn("x", "198.51.100.1", `nobody-${i}@example.test`))).toBe(
        "INVALID_CREDENTIALS" // same code as a wrong password (P1-T7c)
      );
    }
    expect(await reason(signIn(PASSWORD, "198.51.100.1"))).toBe("TOO_MANY_ATTEMPTS");
    expect(await reason(signIn(PASSWORD, "198.51.100.2"))).toBe("OK"); // other IP unaffected
  });

  it("stores only keyed hashes, never the email or IP", async () => {
    await reason(signIn("wrong"));
    const { rows } = await owner.query(`SELECT "emailHash", "ipHash" FROM "LoginFailure"`);
    expect(rows).toHaveLength(1);
    expect(rows[0].emailHash).toBe(loginKey("email", email, process.env.NEXTAUTH_SECRET!));
    expect(JSON.stringify(rows)).not.toContain(email);
    expect(JSON.stringify(rows)).not.toContain("203.0.113.9");
  });

  it("the app role can't update failure rows", async () => {
    const app = new Client({ connectionString: APP_URL });
    await app.connect();
    try {
      await expect(app.query(`UPDATE "LoginFailure" SET "ipHash" = NULL`)).rejects.toThrow(
        /permission denied/
      );
    } finally {
      await app.end();
    }
  });
});

describe("session re-check (jwt callback, real DB)", () => {
  const jwt = authOptions.callbacks!.jwt! as (args: { token: JWT }) => Promise<JWT>;
  const stale = (): JWT => ({
    id: userId,
    role: "SALES",
    organizationId: org,
    checkedAt: Date.now() - ROLE_RECHECK_MS - 1,
  });

  it("picks up a role change after 5 minutes", async () => {
    await owner.query(`UPDATE "Membership" SET role = 'VIEWER' WHERE "userId" = $1`, [userId]);
    const token = await jwt({ token: stale() });
    expect(token.role).toBe("VIEWER");
    expect(token.revoked).toBeFalsy();
    await owner.query(`UPDATE "Membership" SET role = 'SALES' WHERE "userId" = $1`, [userId]);
  });

  it("does not hit the database within 5 minutes", async () => {
    await owner.query(`UPDATE "Membership" SET role = 'VIEWER' WHERE "userId" = $1`, [userId]);
    const token = await jwt({ token: { ...stale(), checkedAt: Date.now() } });
    expect(token.role).toBe("SALES");
    await owner.query(`UPDATE "Membership" SET role = 'SALES' WHERE "userId" = $1`, [userId]);
  });

  it("a removed member's session loses its organization, so every guard sees signed-out", async () => {
    const session = authOptions.callbacks!.session! as unknown as (a: {
      session: { user: { id?: string; role?: string; organizationId?: string }; expires: string };
      token: JWT;
    }) => Promise<{ user: { organizationId?: string } }>;
    await owner.query(`DELETE FROM "Membership" WHERE "userId" = $1`, [userId]);
    const token = await jwt({ token: stale() });
    expect(token.revoked).toBe(true);
    const s = await session({ session: { user: {}, expires: "" }, token });
    expect(s.user.organizationId).toBeUndefined();
    await owner.query(
      `INSERT INTO "Membership" (id, "organizationId", "userId", role) VALUES ($1, $2, $3, 'SALES')`,
      [randomUUID(), org, userId]
    );
  });
});
