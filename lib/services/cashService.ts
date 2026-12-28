/**
 * Bank balances and commitments (P4-T1): the forecast's starting cash and known future payments.
 * Writes run in withTenantTransaction with one audit row each; reads take the tenant client.
 * Rules live in lib/domain/cashflow/cash.ts and commitments.ts.
 */
import { accountKey, cashPosition, type BalanceEntry, type CashPosition } from "@/lib/domain/cashflow/cash";
import { checkCommitment, nextDueOn, type CommitmentCheck, type Frequency } from "@/lib/domain/cashflow/commitments";
import { isPositive, type Decimal } from "@/lib/money";
import { todayIST } from "@/lib/utils/date";
import { writeAudit } from "@/lib/audit";
import { withTenantTransaction, type getTenantClient } from "@/lib/db/tenant";

type Db = ReturnType<typeof getTenantClient>;

export type CommitmentKind = "SALARY" | "RENT" | "EMI" | "GST" | "TDS" | "OTHER";
export const COMMITMENT_KINDS: readonly CommitmentKind[] = ["SALARY", "RENT", "EMI", "GST", "TDS", "OTHER"];
export const FREQUENCIES: readonly Frequency[] = ["ONCE", "WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"];

// ---------- bank balance ----------

/** The latest entry of every account (and so cash today); null when nothing was entered. */
export async function getCashPosition(db: Db, today: Date = todayIST()): Promise<CashPosition | null> {
  // Latest per exact label is enough: the domain then merges labels that differ only in case/spaces.
  const latest: BalanceEntry[] = await db.bankBalanceSnapshot.findMany({
    where: { asOf: { lte: today } },
    orderBy: [{ asOf: "desc" }, { createdAt: "desc" }],
    distinct: ["accountLabel"],
    select: { id: true, accountLabel: true, asOf: true, balance: true, createdAt: true },
  });
  return cashPosition(latest, today);
}

export type BalanceRow = BalanceEntry & { note: string | null };

/** The most recent entries, newest first, for the history list. */
export async function recentBalances(db: Db, take = 20): Promise<BalanceRow[]> {
  return db.bankBalanceSnapshot.findMany({
    orderBy: [{ asOf: "desc" }, { createdAt: "desc" }],
    take,
    select: { id: true, accountLabel: true, asOf: true, balance: true, createdAt: true, note: true },
  });
}

/** Distinct account names already used, for the form's suggestions. */
export async function accountLabels(db: Db): Promise<string[]> {
  const rows: { accountLabel: string }[] = await db.bankBalanceSnapshot.findMany({
    distinct: ["accountLabel"],
    orderBy: { accountLabel: "asc" },
    select: { accountLabel: true },
    take: 50,
  });
  // One suggestion per account ("HDFC" and "hdfc" are the same account).
  const seen = new Set<string>();
  return rows.map((r) => r.accountLabel).filter((l) => !seen.has(accountKey(l)) && !!seen.add(accountKey(l)));
}

export type BalanceInput = { accountLabel: string; asOf: Date; balance: Decimal; note: string | null };
export type BalanceResult = { ok: true; id: string } | { ok: false; error: "FUTURE_DATE" | "LABEL_REQUIRED" };

export async function recordBalance(orgId: string, actorId: string, input: BalanceInput): Promise<BalanceResult> {
  const accountLabel = input.accountLabel.trim().replace(/\s+/g, " ");
  if (!accountLabel) return { ok: false, error: "LABEL_REQUIRED" };
  if (input.asOf > todayIST()) return { ok: false, error: "FUTURE_DATE" };
  return withTenantTransaction(orgId, async (tx) => {
    const row = await tx.bankBalanceSnapshot.create({
      data: { accountLabel, asOf: input.asOf, balance: input.balance, note: input.note, createdById: actorId },
    });
    await writeAudit(tx, { actorId, entity: "BankBalanceSnapshot", entityId: row.id, action: "CREATE", after: row });
    return { ok: true as const, id: row.id as string };
  });
}

/** Removes a mistaken entry (audited). Corrections are normally a newer entry instead. */
export async function removeBalance(orgId: string, actorId: string, id: string): Promise<boolean> {
  return withTenantTransaction(orgId, async (tx) => {
    const before = await tx.bankBalanceSnapshot.findUnique({ where: { id } });
    if (!before) return false;
    await tx.bankBalanceSnapshot.delete({ where: { id } });
    await writeAudit(tx, { actorId, entity: "BankBalanceSnapshot", entityId: id, action: "DELETE", before });
    return true;
  });
}

/**
 * Removes every entry of one account (closed, or a mistyped name), so it leaves cash today.
 * One audit row lists the removed entries. Returns how many were removed.
 */
export async function removeAccount(orgId: string, actorId: string, label: string): Promise<number> {
  const key = accountKey(label);
  if (!key) return 0;
  return withTenantTransaction(orgId, async (tx) => {
    const all: { id: string; accountLabel: string; asOf: Date; balance: Decimal }[] = await tx.bankBalanceSnapshot.findMany({
      select: { id: true, accountLabel: true, asOf: true, balance: true },
      orderBy: { asOf: "desc" },
    });
    const mine = all.filter((e) => accountKey(e.accountLabel) === key);
    if (!mine.length) return 0;
    await tx.bankBalanceSnapshot.deleteMany({ where: { id: { in: mine.map((e) => e.id) } } });
    await writeAudit(tx, {
      actorId,
      entity: "BankBalanceSnapshot",
      entityId: mine[0].id,
      action: "DELETE",
      before: { account: mine[0].accountLabel, entries: mine },
    });
    return mine.length;
  });
}

// ---------- commitments ----------

export type CommitmentRow = {
  id: string;
  label: string;
  kind: CommitmentKind;
  amount: Decimal;
  frequency: Frequency;
  firstDueOn: Date;
  endsOn: Date | null;
  active: boolean;
  notes: string | null;
  /** Null when it has ended. */
  nextDue: Date | null;
};

/** Active commitments first (by next due date), then stopped or ended ones. */
export async function listCommitments(db: Db, today: Date = todayIST()): Promise<CommitmentRow[]> {
  const rows: Omit<CommitmentRow, "nextDue">[] = await db.commitment.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, label: true, kind: true, amount: true, frequency: true, firstDueOn: true, endsOn: true, active: true, notes: true },
  });
  const withNext = rows.map((r) => ({ ...r, nextDue: r.active ? nextDueOn(r, today) : null }));
  const rank = (r: CommitmentRow) => (r.nextDue ? 0 : 1);
  return withNext.sort(
    (a, b) => rank(a) - rank(b) || (a.nextDue?.getTime() ?? 0) - (b.nextDue?.getTime() ?? 0) || a.label.localeCompare(b.label)
  );
}

export async function getCommitment(db: Db, id: string): Promise<Omit<CommitmentRow, "nextDue"> | null> {
  return db.commitment.findUnique({
    where: { id },
    select: { id: true, label: true, kind: true, amount: true, frequency: true, firstDueOn: true, endsOn: true, active: true, notes: true },
  });
}

export type CommitmentInput = {
  label: string;
  kind: CommitmentKind;
  amount: Decimal;
  frequency: Frequency;
  firstDueOn: Date;
  endsOn: Date | null;
  notes: string | null;
};
export type SaveResult = { ok: true; id: string } | Exclude<CommitmentCheck, { ok: true }> | { ok: false; error: "NOT_FOUND" };

function check(input: CommitmentInput) {
  return checkCommitment({ ...input, amountPositive: isPositive(input.amount) });
}

export async function createCommitment(orgId: string, actorId: string, input: CommitmentInput): Promise<SaveResult> {
  const c = check(input);
  if (!c.ok) return c;
  return withTenantTransaction(orgId, async (tx) => {
    const row = await tx.commitment.create({ data: { ...input, label: input.label.trim(), createdById: actorId } });
    await writeAudit(tx, { actorId, entity: "Commitment", entityId: row.id, action: "CREATE", after: row });
    return { ok: true as const, id: row.id as string };
  });
}

/** Edits a commitment; `active` false stops it (kept for history, left out of the forecast). */
export async function updateCommitment(
  orgId: string,
  actorId: string,
  id: string,
  input: CommitmentInput & { active: boolean }
): Promise<SaveResult> {
  const c = check(input);
  if (!c.ok) return c;
  return withTenantTransaction(orgId, async (tx) => {
    const before = await tx.commitment.findUnique({ where: { id } });
    if (!before) return { ok: false as const, error: "NOT_FOUND" as const };
    const after = await tx.commitment.update({ where: { id }, data: { ...input, label: input.label.trim() } });
    await writeAudit(tx, { actorId, entity: "Commitment", entityId: id, action: "UPDATE", before, after });
    return { ok: true as const, id };
  });
}
