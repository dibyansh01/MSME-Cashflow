/**
 * P4-T1: bank balances and commitments against a real database, as `cashflow_app` (RLS on).
 */
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getServerSession, type Session } from "next-auth";
import { addBalance, removeAccountAction, removeBalanceAction, saveCommitment } from "@/app/cash/actions";
import { accountLabels, getCashPosition, listCommitments, recentBalances } from "@/lib/services/cashService";
import { getTenantClient } from "@/lib/db/tenant";
import { formatINR } from "@/lib/money";
import { addDays, parseDateOnly, todayIST } from "@/lib/utils/date";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const APP_URL = process.env.INTEGRATION_APP_URL!;
const org = `it-cash-${randomUUID()}`;
const otherOrg = `it-cash-other-${randomUUID()}`;
const me = `it-cash-user-${randomUUID()}`;
let owner: Client;
const q = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;
const ymd = (dt: Date) => dt.toISOString().slice(0, 10);
const today = todayIST();

const as = (role: string, organizationId = org) =>
  vi.mocked(getServerSession).mockResolvedValue({ user: { id: me, role, organizationId } } as unknown as Session);
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const redirected = (p: Promise<unknown>) => p.then(() => null, (e: { url?: string }) => e.url ?? Promise.reject(e));

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await q(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Cash'), ($2, 'Other')`, [org, otherOrg]);
});
afterAll(async () => {
  if (!owner) return;
  for (const t of ["AuditLog", "BankBalanceSnapshot", "Commitment"])
    await q(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  await q(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});

describe("bank balance", () => {
  it("only Owner and Accounts enter balances", async () => {
    for (const role of ["SALES", "COLLECTOR", "VIEWER"]) {
      as(role);
      expect((await addBalance({}, form({ accountLabel: "HDFC", balance: "1", asOf: ymd(today) }))).error).toMatch(/role doesn/);
      expect((await saveCommitment({}, form({ label: "x" }))).error).toMatch(/role doesn/);
    }
  });

  it("entries per account, latest counts, overdraft is minus; audited; removable", async () => {
    as("ACCOUNTS");
    const y = ymd(addDays(today, -1));
    expect(await addBalance({}, form({ accountLabel: "HDFC current", balance: "4,00,000", asOf: y }))).toMatchObject({ success: true });
    expect(await addBalance({}, form({ accountLabel: " hdfc  CURRENT", balance: "4,20,000.50", asOf: y }))).toMatchObject({
      success: true,
      message: "Saved: hdfc  CURRENT ₹4,20,000.50.",
    });
    expect(
      await addBalance({}, form({ accountLabel: "SBI CC", balance: "1,50,000", asOf: ymd(addDays(today, -10)), overdrawn: "on" }))
    ).toMatchObject({ message: "Saved: SBI CC -₹1,50,000.00." });
    expect((await addBalance({}, form({ accountLabel: "HDFC", balance: "1", asOf: ymd(addDays(today, 1)) }))).error).toMatch(/future/);
    expect((await addBalance({}, form({ accountLabel: "HDFC", balance: "1.234", asOf: y }))).error).toMatch(/valid amount/);

    const db = getTenantClient(org);
    const p = (await getCashPosition(db, today))!;
    expect(formatINR(p.total)).toBe("₹2,70,000.50");
    expect(p.ageDays).toBe(10);
    expect(p.stale).toBe(true);
    // Labels are stored tidied (spaces collapsed); the two HDFC spellings are one account.
    expect(p.accounts.map((a) => a.accountLabel)).toEqual(["hdfc CURRENT", "SBI CC"]);
    expect(await q(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "organizationId" = $1 AND entity = 'BankBalanceSnapshot'`, [org])).toEqual([{ n: 3 }]);

    // Remove the overdraft entry (a mistake): audited with what was removed.
    const sbi = (await recentBalances(db)).find((r) => r.accountLabel === "SBI CC")!;
    as("OWNER", otherOrg);
    expect((await removeBalanceAction({}, form({ id: sbi.id }))).error).toMatch(/not found/); // another company
    as("OWNER");
    expect(await removeBalanceAction({}, form({ id: sbi.id }))).toEqual({ success: true, message: "Entry removed." });
    expect(formatINR((await getCashPosition(db, today))!.total)).toBe("₹4,20,000.50");
    const [del] = await q(`SELECT before FROM "AuditLog" WHERE "organizationId" = $1 AND action = 'DELETE'`, [org]);
    expect(del.before.accountLabel).toBe("SBI CC");
    // Another company sees nothing.
    expect(await getCashPosition(getTenantClient(otherOrg), today)).toBeNull();

    // A correction dated earlier than the wrong entry doesn't count; removing the wrong one does.
    await addBalance({}, form({ accountLabel: "Axis", balance: "9,99,999", asOf: ymd(today) }));
    await addBalance({}, form({ accountLabel: "Axis", balance: "10,000", asOf: y }));
    expect(formatINR((await getCashPosition(db, today))!.total)).toBe("₹14,19,999.50");
    const wrong = (await recentBalances(db)).find((r) => r.accountLabel === "Axis" && ymd(r.asOf) === ymd(today))!;
    await removeBalanceAction({}, form({ id: wrong.id }));
    expect(formatINR((await getCashPosition(db, today))!.total)).toBe("₹4,30,000.50");

    // A mistyped account is removed as a whole (all its entries), with one audit row.
    await addBalance({}, form({ accountLabel: "HDFC curent", balance: "5", asOf: y }));
    await addBalance({}, form({ accountLabel: "hdfc CURENT", balance: "6", asOf: ymd(today) }));
    expect(await accountLabels(db)).toHaveLength(3); // case variants suggested once
    as("OWNER", otherOrg);
    expect((await removeAccountAction({}, form({ accountLabel: "HDFC curent" }))).error).toMatch(/not found/);
    as("OWNER");
    expect(await removeAccountAction({}, form({ accountLabel: "HDFC curent" }))).toEqual({
      success: true,
      message: "Removed HDFC curent (2 entries).",
    });
    expect((await getCashPosition(db, today))!.accounts.map((a) => a.accountLabel)).toEqual(["Axis", "hdfc CURRENT"]);
    const [acct] = await q(
      `SELECT before FROM "AuditLog" WHERE "organizationId" = $1 AND action = 'DELETE' AND before ? 'entries'`,
      [org]
    );
    expect(acct.before.entries).toHaveLength(2);
  });

  it("the app role can't edit a balance entry or delete a commitment (database grants)", async () => {
    const app = new Client({ connectionString: APP_URL });
    await app.connect();
    try {
      await app.query("BEGIN");
      await app.query(`SELECT set_config('app.current_org', $1, true)`, [org]);
      await expect(app.query(`UPDATE "BankBalanceSnapshot" SET balance = 1`)).rejects.toThrow(/permission denied/);
      await app.query("ROLLBACK");
      await app.query("BEGIN");
      await app.query(`SELECT set_config('app.current_org', $1, true)`, [org]);
      await expect(app.query(`DELETE FROM "Commitment"`)).rejects.toThrow(/permission denied/);
      await app.query("ROLLBACK");
    } finally {
      await app.end();
    }
  });
});

describe("commitments", () => {
  it("add, list with next due date, edit, stop; audited; checks", async () => {
    as("OWNER");
    const first = parseDateOnly("2026-01-31")!;
    const base = { label: "Factory rent", kind: "RENT", amount: "50,000", frequency: "MONTHLY", firstDueOn: ymd(first), endsOn: "" };
    expect(await redirected(saveCommitment({}, form(base)))).toBe("/cash");
    expect((await saveCommitment({}, form({ ...base, endsOn: "2025-12-31" }))).error).toMatch(/end date can’t be before/);
    expect((await saveCommitment({}, form({ ...base, amount: "0" }))).error).toMatch(/valid amount|more than zero/);
    expect((await saveCommitment({}, form({ ...base, kind: "BONUS" }))).error).toMatch(/what it is for/);
    expect(await redirected(saveCommitment({}, form({ ...base, label: "Old EMI", kind: "EMI", endsOn: "2026-06-30" })))).toBe("/cash");

    const db = getTenantClient(org);
    const list = await listCommitments(db, parseDateOnly("2026-12-28")!);
    expect(list.map((c) => [c.label, c.nextDue && ymd(c.nextDue)])).toEqual([
      ["Factory rent", "2026-12-31"],
      ["Old EMI", null], // ended
    ]);

    const rent = list[0];
    expect(
      await redirected(saveCommitment({}, form({ ...base, id: rent.id, amount: "55,000", active: "off" })))
    ).toBe("/cash");
    const after = (await listCommitments(db, parseDateOnly("2026-12-28")!)).find((c) => c.id === rent.id)!;
    expect([after.active, formatINR(after.amount), after.nextDue]).toEqual([false, "₹55,000.00", null]);
    const audits = await q(`SELECT action, before, after FROM "AuditLog" WHERE "organizationId" = $1 AND entity = 'Commitment' ORDER BY at, action`, [org]);
    expect(audits.map((a) => a.action).slice(0, 3)).toEqual(["CREATE", "CREATE", "UPDATE"]);
    expect([audits[2].before.amount, audits[2].after.amount, audits[2].after.active]).toEqual(["50000", "55000", false]);

    // An edit must state the status; restarting a stopped one works.
    expect((await saveCommitment({}, form({ ...base, id: rent.id }))).error).toMatch(/status/);
    expect(await redirected(saveCommitment({}, form({ ...base, id: rent.id, active: "on" })))).toBe("/cash");
    expect((await listCommitments(db, parseDateOnly("2026-12-28")!)).find((c) => c.id === rent.id)!.active).toBe(true);

    // Another company can't edit it.
    as("OWNER", otherOrg);
    expect((await saveCommitment({}, form({ ...base, id: rent.id, active: "on" }))).error).toMatch(/not found/);
    expect(await listCommitments(getTenantClient(otherOrg))).toEqual([]);
  });
});
