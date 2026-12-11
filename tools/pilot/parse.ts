/**
 * PX-T1 pilot (throwaway): read a Tally/Busy "Bills Receivable" or "Bills Payable" export.
 * Pure functions here; file reading lives in `read.ts`. Replaced by the real importer (P3).
 */
import { d, isPositive, MoneyError, type Decimal } from "@/lib/money";
import { addDays, dateOnlyFromCell, parseDateOnly } from "@/lib/utils/date";

export type Cell = string | Date | null;
export type BillKind = "receivable" | "payable";

export type Bill = {
  party: string;
  ref: string;
  billDate: Date | null;
  dueDate: Date;
  amount: Decimal;
  /** How the due date was found, for the assumptions list. */
  dueFrom: "due column" | "overdue days" | "bill date + credit days";
};

export type Skipped = { row: number; reason: string };
export type ParseResult =
  { ok: true; bills: Bill[]; skipped: Skipped[] } | { ok: false; error: string };

const ALIASES = {
  party: [
    "party's name",
    "party name",
    "party",
    "name of party",
    "customer",
    "vendor",
    "supplier",
    "particulars",
    "ledger",
  ],
  ref: [
    "ref. no.",
    "ref no",
    "ref. no",
    "reference",
    "bill no",
    "bill no.",
    "invoice no",
    "invoice no.",
    "voucher no",
    "vch no.",
  ],
  billDate: ["date", "bill date", "invoice date", "vch date"],
  dueDate: ["due on", "due date", "due"],
  amount: ["pending amount", "pending", "balance", "outstanding", "closing balance", "amount"],
  overdue: ["overdue by days", "overdue by", "overdue days", "overdue"],
} as const;

type Field = keyof typeof ALIASES;

const norm = (c: Cell) =>
  typeof c === "string" ? c.trim().toLowerCase().replace(/\s+/g, " ") : "";

/** Finds the header row (first 20 rows) and the column of each field. */
export function findHeader(
  rows: Cell[][]
): { row: number; cols: Partial<Record<Field, number>> } | null {
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const cells = rows[r].map(norm);
    const cols: Partial<Record<Field, number>> = {};
    for (const field of Object.keys(ALIASES) as Field[]) {
      // exact alias match first, then "starts with" (e.g. "Pending Amount (Rs.)")
      let idx = cells.findIndex((c) => (ALIASES[field] as readonly string[]).includes(c));
      if (idx < 0) {
        idx = cells.findIndex(
          (c) => c && (ALIASES[field] as readonly string[]).some((a) => c.startsWith(a))
        );
      }
      if (idx >= 0 && !Object.values(cols).includes(idx)) cols[field] = idx;
    }
    if (cols.party !== undefined && cols.amount !== undefined) return { row: r, cols };
  }
  return null;
}

/**
 * Parses an amount like "1,23,456.78 Dr". The natural side (Dr for receivables, Cr for
 * payables) is positive; the other side (advance / on-account) is negative.
 */
export function parseAmount(raw: Cell, kind: BillKind): Decimal | null {
  if (raw === null || raw instanceof Date) return null;
  let s = raw.trim();
  let sign = 1;
  const m = s.match(/\s*(dr|cr)\.?$/i);
  if (m) {
    const side = m[1].toLowerCase();
    sign = (kind === "receivable") === (side === "dr") ? 1 : -1;
    s = s.slice(0, m.index).trim();
  }
  if (!s) return null;
  try {
    const value = d(s);
    return sign === 1 ? value : value.negated();
  } catch (e) {
    if (e instanceof MoneyError) return null;
    throw e;
  }
}

function parseDateCell(c: Cell): Date | null {
  if (c instanceof Date) return dateOnlyFromCell(c);
  if (typeof c === "string" && c.trim()) return parseDateOnly(c);
  return null;
}

export function parseBills(
  rows: Cell[][],
  opts: { kind: BillKind; asOf: Date; defaultCreditDays: number }
): ParseResult {
  const header = findHeader(rows);
  if (!header) {
    return {
      ok: false,
      error:
        'Couldn\'t find the header row. Expected columns like "Party\'s Name" and "Pending Amount" in the first 20 rows.',
    };
  }
  const { cols } = header;
  const get = (row: Cell[], f: Field): Cell =>
    cols[f] === undefined ? null : (row[cols[f]!] ?? null);

  const bills: Bill[] = [];
  const skipped: Skipped[] = [];
  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r];
    const lineNo = r + 1;
    const partyCell = get(row, "party");
    const party = typeof partyCell === "string" ? partyCell.trim() : "";
    if (!party && row.every((c) => c === null || (typeof c === "string" && !c.trim()))) continue;
    if (/^(grand\s+)?total\b/i.test(party) || /^total\b/i.test(norm(row[0] ?? null))) continue;
    if (!party) {
      skipped.push({ row: lineNo, reason: "no party name" });
      continue;
    }

    const amount = parseAmount(get(row, "amount"), opts.kind);
    if (amount === null) {
      skipped.push({ row: lineNo, reason: "amount missing or not a number" });
      continue;
    }
    if (!isPositive(amount)) {
      skipped.push({ row: lineNo, reason: "advance / on-account or zero balance, not counted" });
      continue;
    }

    const billDate = parseDateCell(get(row, "billDate"));
    const due = parseDateCell(get(row, "dueDate"));
    const overdueRaw = get(row, "overdue");
    const overdue =
      typeof overdueRaw === "string" && /^-?\d+$/.test(overdueRaw.trim())
        ? Number(overdueRaw.trim())
        : null;

    let dueDate: Date;
    let dueFrom: Bill["dueFrom"];
    if (due) {
      dueDate = due;
      dueFrom = "due column";
    } else if (overdue !== null) {
      dueDate = addDays(opts.asOf, -overdue);
      dueFrom = "overdue days";
    } else if (billDate) {
      dueDate = addDays(billDate, opts.defaultCreditDays);
      dueFrom = "bill date + credit days";
    } else {
      skipped.push({ row: lineNo, reason: "no due date, overdue days or bill date" });
      continue;
    }

    const refCell = get(row, "ref");
    bills.push({
      party,
      ref: typeof refCell === "string" ? refCell.trim() : "",
      billDate,
      dueDate,
      amount,
      dueFrom,
    });
  }
  return { ok: true, bills, skipped };
}
