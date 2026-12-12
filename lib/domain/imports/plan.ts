/**
 * Import planning (P3-T1a, ADR 0005). Pure: decides what each row of an outstanding-bills file
 * would do, before anything is written.
 *
 *   partyKey(name) = lower case, spaces collapsed, trailing dots dropped ("Gupta  Hardware." →
 *                    "gupta hardware"). Fuzzy matching is P3-T3; this only joins exact names.
 *   billKey        = partyKey + "|" + reference (lower case), or, with no reference,
 *                    partyKey + "|" + bill date + "|" + amount. Stored as Invoice.externalRef.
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
  amount: Decimal;
}): string {
  const p = partyKey(bill.party);
  const ref = bill.ref.trim().toLowerCase().replace(/\s+/g, " ");
  if (ref) return `${p}|${ref}`;
  return `${p}|${bill.billDate ? iso(bill.billDate) : ""}|${bill.amount.toFixed(2)}`;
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
    const key = billKey(b);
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
        message: `same bill as row ${firstRow} (same party and reference); only one can be imported, fix the file`,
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
    rows.push({ rowNumber: b.row, status: "READY", data, message: partyId ? null : "new party" });
  }

  // A bill whose duplicate later turns out to be the error keeps its READY status: the first
  // occurrence is fine on its own, the user fixes the second.
  rows.sort((a, b) => a.rowNumber - b.rowNumber);
  return { rows, readyCount, readyTotal, newParties: newParties.size };
}
