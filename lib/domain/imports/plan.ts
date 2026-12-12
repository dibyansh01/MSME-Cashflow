/**
 * Import planning (P3-T1a, ADR 0005). Pure: decides what each row of an outstanding-bills file
 * would do, before anything is written.
 *
 *   partyKey(name) = lower case, spaces collapsed, trailing dots dropped ("Gupta  Hardware." →
 *                    "gupta hardware"). Only equal keys join automatically; close names are
 *                    suggestions the person confirms (matching.ts, P3-T3).
 *   billKey        = partyKey + "|" + reference (lower case). With no reference:
 *                    partyKey + "|" + bill date (or "due " + due date) + "|" + amount, and
 *                    "#2", "#3"… for further identical bills in the same file. Stored as
 *                    Invoice.externalRef. Bills without a reference are matched less reliably
 *                    across files (a paid bill and a new one of the same amount and date look
 *                    alike), so their rows say so.
 *
 *   READY     → will be created (and its party, if new)
 *   DUPLICATE → this bill was already imported (same billKey): skipped, so re-uploading is safe
 *   SKIPPED   → not a bill to import (advance / on-account, zero balance)
 *   ERROR     → can't be read, or the same bill appears twice in this file; fix the file
 */
import { add, zero, type Decimal } from "@/lib/money";
import type { Bill, Skipped } from "./bills";

export type RowStatus = "READY" | "DUPLICATE" | "SKIPPED" | "ERROR";

/** Normalised values of a bill row, as stored on the staged row (JSON-safe). */
export type StagedBill = {
  party: string;
  partyKey: string;
  /** Existing party id, or null when the import will create the party. */
  partyId: string | null;
  /**
   * Set when the person said this new name is an existing party (P3-T3): its bills go to that
   * party and no new one is created. Never set automatically.
   */
  matchedPartyId?: string;
  matchedPartyName?: string;
  ref: string;
  billKey: string;
  billDate: string | null;
  dueDate: string;
  amount: string;
  dueFrom: Bill["dueFrom"];
};

export type PlannedRow = {
  rowNumber: number;
  status: RowStatus;
  data: StagedBill | null;
  message: string | null;
};

export type ImportPlan = {
  rows: PlannedRow[];
  readyCount: number;
  readyTotal: Decimal;
  newParties: number;
};

const iso = (dt: Date) => dt.toISOString().slice(0, 10);

export function partyKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ").replace(/\.+$/, "");
}

export function billKey(bill: {
  party: string;
  ref: string;
  billDate: Date | null;
  dueDate: Date;
  amount: Decimal;
}): string {
  const p = partyKey(bill.party);
  const ref = bill.ref.trim().toLowerCase().replace(/\s+/g, " ");
  if (ref) return `${p}|${ref}`;
  const when = bill.billDate ? iso(bill.billDate) : `due ${iso(bill.dueDate)}`;
  return `${p}|${when}|${bill.amount.toFixed(2)}`;
}

/** Parser skips that are not mistakes: nothing to import on these rows. */
const NOT_AN_ERROR = /advance|on-account|zero balance/i;

export function planBillImport(input: {
  bills: readonly Bill[];
  skipped: readonly Skipped[];
  /** partyKey → id of the existing customer (or vendor). */
  existingParties: ReadonlyMap<string, string>;
  /** billKeys already imported into this organization. */
  existingBillKeys: ReadonlySet<string>;
}): ImportPlan {
  const rows: PlannedRow[] = [];
  const seen = new Map<string, number>();
  const occurrences = new Map<string, number>();
  const newParties = new Set<string>();
  let readyCount = 0;
  let readyTotal = zero();

  for (const s of input.skipped) {
    const isError = !NOT_AN_ERROR.test(s.reason);
    rows.push({
      rowNumber: s.row,
      status: isError ? "ERROR" : "SKIPPED",
      data: null,
      message: s.reason,
    });
  }

  for (const b of input.bills) {
    let key = billKey(b);
    const noRef = !b.ref.trim();
    if (noRef) {
      // Identical bills without a reference are separate bills: number them within the file.
      const n = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, n);
      if (n > 1) key = `${key}#${n}`;
    }
    const pk = partyKey(b.party);
    const partyId = input.existingParties.get(pk) ?? null;
    const data: StagedBill = {
      party: b.party.trim(),
      partyKey: pk,
      partyId,
      ref: b.ref,
      billKey: key,
      billDate: b.billDate ? iso(b.billDate) : null,
      dueDate: iso(b.dueDate),
      amount: b.amount.toFixed(2),
      dueFrom: b.dueFrom,
    };
    const firstRow = seen.get(key);
    if (firstRow !== undefined) {
      rows.push({
        rowNumber: b.row,
        status: "ERROR",
        data,
        message: `same bill number as row ${firstRow} for the same party; only one can be imported, fix the file`,
      });
      continue;
    }
    seen.set(key, b.row);
    if (input.existingBillKeys.has(key)) {
      rows.push({
        rowNumber: b.row,
        status: "DUPLICATE",
        data,
        message: "already imported earlier; skipped",
      });
      continue;
    }
    if (!partyId) newParties.add(pk);
    readyCount++;
    readyTotal = add(readyTotal, b.amount);
    const notes = [
      partyId ? null : "new party",
      noRef ? "no bill number: matched by party, date and amount" : null,
    ].filter(Boolean);
    rows.push({
      rowNumber: b.row,
      status: "READY",
      data,
      message: notes.length ? notes.join("; ") : null,
    });
  }

  rows.sort((a, b) => a.rowNumber - b.rowNumber);
  return { rows, readyCount, readyTotal, newParties: newParties.size };
}
