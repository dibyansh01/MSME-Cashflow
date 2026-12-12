/**
 * Reads for the import screens (P3-T4). Tenant-scoped client in, plain rows out: amounts are
 * text, never JavaScript numbers.
 */
import type { getTenantClient } from "@/lib/db/tenant";
import type { StagedBill } from "@/lib/domain/imports/plan";
import { partySuggester, type Suggestion } from "@/lib/domain/imports/matching";
import { add, d, formatINR, zero, type Decimal } from "@/lib/money";
import { formatDateOnly } from "@/lib/utils/date";

type Db = ReturnType<typeof getTenantClient>;

export const ROW_STATUSES = ["READY", "DUPLICATE", "SKIPPED", "ERROR"] as const;
export type RowStatus = (typeof ROW_STATUSES)[number];

export type BatchSummary = {
  id: string;
  kind: "CUSTOMER_OUTSTANDING" | "VENDOR_OUTSTANDING" | "PARTY_MASTER" | "BANK_BALANCE_CSV";
  status: "PREVIEWED" | "COMMITTED" | "ROLLED_BACK" | "DISCARDED";
  fileName: string;
  asOf: string;
  createdAt: Date;
  rowCount: number;
  readyCount: number;
  readyTotal: string;
  counts: Record<RowStatus, number>;
};

type StoredBatch = {
  id: string;
  kind: BatchSummary["kind"];
  status: BatchSummary["status"];
  fileName: string;
  asOf: Date;
  createdAt: Date;
  rowCount: number;
  readyCount: number;
  readyTotal: Decimal;
};

function summary(b: StoredBatch, counts: Record<RowStatus, number>): BatchSummary {
  return {
    id: b.id,
    kind: b.kind,
    status: b.status,
    fileName: b.fileName,
    asOf: formatDateOnly(b.asOf),
    createdAt: b.createdAt,
    rowCount: b.rowCount,
    readyCount: b.readyCount,
    readyTotal: formatINR(b.readyTotal),
    counts,
  };
}

const zeroCounts = (): Record<RowStatus, number> => ({ READY: 0, DUPLICATE: 0, SKIPPED: 0, ERROR: 0 });

/** The latest 50 imports, newest first. */
export async function listBatches(db: Db): Promise<BatchSummary[]> {
  const batches: StoredBatch[] = await db.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  if (!batches.length) return [];
  const grouped: { batchId: string; status: RowStatus; _count: { _all: number } }[] = await db.importRow.groupBy({
    by: ["batchId", "status"],
    where: { batchId: { in: batches.map((b) => b.id) } },
    _count: { _all: true },
  });
  return batches.map((b) => {
    const counts = zeroCounts();
    for (const g of grouped) if (g.batchId === b.id) counts[g.status] = g._count._all;
    return summary(b, counts);
  });
}

export type BatchRow = {
  rowNumber: number;
  status: RowStatus;
  party: string;
  ref: string;
  dueDate: string;
  amount: string;
  message: string;
};

/** Most rows shown on screen; the error file has them all. */
export const ROWS_SHOWN = 500;

function rowOf(r: { rowNumber: number; status: RowStatus; data: StagedBill | null; message: string | null }): BatchRow {
  return {
    rowNumber: r.rowNumber,
    status: r.status,
    party: r.data?.party ?? "",
    ref: r.data?.ref ?? "",
    dueDate: r.data?.dueDate ?? "",
    amount: r.data?.amount ?? "",
    message: r.message ?? "",
  };
}

/** One import with its rows (optionally one status only). */
export async function getBatch(
  db: Db,
  id: string,
  status?: RowStatus | readonly RowStatus[],
  take: number = ROWS_SHOWN
): Promise<{ batch: BatchSummary; rows: BatchRow[] } | null> {
  const b: StoredBatch | null = await db.importBatch.findUnique({ where: { id } });
  if (!b) return null;
  const [grouped, rows] = await Promise.all([
    db.importRow.groupBy({ by: ["status"], where: { batchId: id }, _count: { _all: true } }),
    db.importRow.findMany({
      where: {
        batchId: id,
        ...(typeof status === "string" ? { status } : status ? { status: { in: [...status] } } : {}),
      },
      orderBy: { rowNumber: "asc" },
      take,
      select: { rowNumber: true, status: true, data: true, message: true },
    }),
  ]);
  const counts = zeroCounts();
  for (const g of grouped as { status: RowStatus; _count: { _all: number } }[]) counts[g.status] = g._count._all;
  return { batch: summary(b, counts), rows: rows.map(rowOf) };
}

/**
 * One CSV cell. Text starting with = + - @ (or a tab/CR) would run as a formula in Excel, so it
 * gets a leading '; plain numbers such as -25000.00 are left alone. Quotes, commas and line
 * breaks are quoted per RFC 4180.
 */
export function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const PROBLEM_STATUSES = ["DUPLICATE", "SKIPPED", "ERROR"] as const;

/** CSV of every row that won't be imported (duplicates, skipped, errors), for fixing the file. */
export async function problemRowsCsv(db: Db, id: string): Promise<string | null> {
  const found = await getBatch(db, id, PROBLEM_STATUSES, 100_000);
  if (!found) return null;
  const lines = [["Row", "Status", "Party", "Bill no.", "Due date", "Amount", "Why"].join(",")];
  for (const r of found.rows) {
    lines.push([r.rowNumber, r.status, r.party, r.ref, r.dueDate, r.amount, r.message].map(csvCell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

export type NameToCheck = {
  partyKey: string;
  name: string;
  bills: number;
  total: string;
  matchedPartyId: string | null;
  matchedPartyName: string | null;
  suggestions: Suggestion[];
};

/**
 * P3-T3: the names in a previewed file that would create a new customer/vendor, each with the
 * existing parties it may be (computed now, against today's parties). Names with suggestions or a
 * saved choice come first. Empty once the batch is no longer a preview.
 */
export async function namesToCheck(db: Db, batchId: string): Promise<NameToCheck[]> {
  const batch: { kind: BatchSummary["kind"]; status: BatchSummary["status"] } | null = await db.importBatch.findUnique({
    where: { id: batchId },
    select: { kind: true, status: true },
  });
  if (!batch || batch.status !== "PREVIEWED") return [];
  const rows: { data: StagedBill }[] = await db.importRow.findMany({
    where: { batchId, status: "READY" },
    orderBy: { rowNumber: "asc" },
    select: { data: true },
  });
  const byKey = new Map<string, { name: string; bills: number; total: Decimal; matchedPartyId: string | null; matchedPartyName: string | null }>();
  for (const { data } of rows) {
    if (data.partyId !== null) continue;
    const e = byKey.get(data.partyKey) ?? {
      name: data.party,
      bills: 0,
      total: zero(),
      matchedPartyId: data.matchedPartyId ?? null,
      matchedPartyName: data.matchedPartyName ?? null,
    };
    e.bills += 1;
    e.total = add(e.total, d(data.amount));
    byKey.set(data.partyKey, e);
  }
  if (!byKey.size) return [];
  const parties: { id: string; name: string }[] =
    batch.kind === "VENDOR_OUTSTANDING"
      ? await db.vendor.findMany({ select: { id: true, name: true } })
      : await db.customer.findMany({ select: { id: true, name: true } });
  const suggest = partySuggester(parties);
  const out: NameToCheck[] = [...byKey].map(([partyKey, e]) => ({
    partyKey,
    name: e.name,
    bills: e.bills,
    total: formatINR(e.total),
    matchedPartyId: e.matchedPartyId,
    matchedPartyName: e.matchedPartyName,
    suggestions: suggest(e.name),
  }));
  const weight = (n: NameToCheck) => (n.matchedPartyId || n.suggestions.length ? 0 : 1);
  return out.sort((a, b) => weight(a) - weight(b) || a.name.localeCompare(b.name));
}
