/**
 * Reads a Tally/Busy "Bills Receivable" or "Bills Payable" export (outstanding bills). Pure.
 * Started as the PX-T1 pilot parser; moved here in P3-T1a and shared by the pilot and the
 * importer. Turning a file into rows of cells lives in lib/imports/readRows.ts.
 */
import { d, isPositive, MoneyError, type Decimal } from "@/lib/money";
import { addDays, dateOnlyFromCell, parseDateOnly } from "@/lib/utils/date";

export type Cell = string | Date | null;
export type BillKind = "receivable" | "payable";

export type Bill = {
  /** Line number in the file (1-based), for messages. */
  row: number;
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
      // Aliases are in priority order ("pending amount" beats a bare "amount" column).
      // For each alias: exact match first, then "starts with" (e.g. "Pending Amount (Rs.)").
      const taken = Object.values(cols);
      for (const alias of ALIASES[field] as readonly string[]) {
        let idx = cells.findIndex((c, i) => c === alias && !taken.includes(i));
        if (idx < 0) idx = cells.findIndex((c, i) => c.startsWith(alias) && !taken.includes(i));
        if (idx >= 0) {
          cols[field] = idx;
          break;
        }
      }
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

/** null = empty cell; "invalid" = something is there but it isn't a date we can read. */
function parseDateCell(c: Cell): Date | null | "invalid" {
  if (c instanceof Date) return dateOnlyFromCell(c);
  if (typeof c === "string" && c.trim()) return parseDateOnly(c) ?? "invalid";
  return null;
}

/** "56", "56 days", "56 Days" → 56; empty → null; anything else → "invalid". */
function parseOverdue(c: Cell): number | null | "invalid" {
  if (typeof c !== "string" || !c.trim()) return null;
  const m = c.trim().match(/^(-?\d+)(\s*days?)?$/i);
  return m ? Number(m[1]) : "invalid";
}

/** Summary rows in Tally/Busy reports that are not bills. */
const NOT_A_BILL =
  /^((grand|sub)\s*total|total|opening\s+balance|closing\s+balance|carried\s+forward|brought\s+forward|c\/f|b\/f)\b/i;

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
    if (NOT_A_BILL.test(party) || NOT_A_BILL.test(norm(row[0] ?? null))) continue;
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

    // A cell that has something we can't read is an error, never a silent fallback.
    const billDate = parseDateCell(get(row, "billDate"));
    const due = parseDateCell(get(row, "dueDate"));
    const overdue = parseOverdue(get(row, "overdue"));
    const unreadable = [
      due === "invalid" && "due date",
      billDate === "invalid" && "bill date",
      overdue === "invalid" && "overdue days",
    ].filter(Boolean);
    if (unreadable.length) {
      skipped.push({
        row: lineNo,
        reason: `can't read the ${unreadable.join(", ")} (use dd-mm-yyyy); bill NOT counted`,
      });
      continue;
    }

    let dueDate: Date;
    let dueFrom: Bill["dueFrom"];
    if (due instanceof Date) {
      dueDate = due;
      dueFrom = "due column";
    } else if (overdue !== null) {
      dueDate = addDays(opts.asOf, -overdue);
      dueFrom = "overdue days";
    } else if (billDate) {
      dueDate = addDays(billDate as Date, opts.defaultCreditDays);
      dueFrom = "bill date + credit days";
    } else {
      skipped.push({ row: lineNo, reason: "no due date, overdue days or bill date" });
      continue;
    }

    const refCell = get(row, "ref");
    bills.push({
      row: lineNo,
      party,
      ref: typeof refCell === "string" ? refCell.trim() : "",
      billDate: billDate instanceof Date ? billDate : null,
      dueDate,
      amount,
      dueFrom,
    });
  }
  return { ok: true, bills, skipped };
}
