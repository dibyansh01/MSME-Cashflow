/**
 * Promise-to-pay evaluation (P2-T5). Pure. Kept / broken / open is computed from receipts each
 * time, never stored (same principle as overdue, ADR 0003).
 *
 *   counts toward a promise = the customer's receipts received on or after the day it was made
 *                             and on or before the promised date
 *   one receipt is never counted twice: per customer, promises are filled in order of promised
 *   date (then date made, then id), each taking what's left of the receipts in its window
 *   KEPT   = what counted ≥ promised amount
 *   BROKEN = not kept and the promised date is before today (India date)
 *   OPEN   = not kept yet and the promised date is today or later
 *
 * Opening receipts (paid before the invoice was entered) must be left out by the caller.
 */
import { add, gte, isPositive, lt, sub, zero, type Decimal } from "@/lib/money";

export type PromiseStatus = "KEPT" | "BROKEN" | "OPEN";

export interface PromiseFacts {
  id: string;
  customerId: string;
  amount: Decimal;
  madeOn: Date;
  promisedFor: Date;
}

export interface ReceiptFacts {
  customerId: string;
  amount: Decimal;
  receivedOn: Date;
}

export interface PromiseOutcome {
  status: PromiseStatus;
  /** Money received in the promise's window that counted toward it (at most the amount). */
  kept: Decimal;
  /** amount − kept */
  short: Decimal;
}

const t = (x: Date) => x.getTime();

export function evaluatePromises(
  promises: readonly PromiseFacts[],
  receipts: readonly ReceiptFacts[],
  today: Date
): Map<string, PromiseOutcome> {
  const result = new Map<string, PromiseOutcome>();
  const byCustomer = new Map<string, { receivedOn: Date; left: Decimal }[]>();
  for (const r of [...receipts].sort((a, b) => t(a.receivedOn) - t(b.receivedOn))) {
    if (!isPositive(r.amount)) continue;
    const list = byCustomer.get(r.customerId) ?? [];
    list.push({ receivedOn: r.receivedOn, left: r.amount });
    byCustomer.set(r.customerId, list);
  }

  const ordered = [...promises].sort(
    (a, b) =>
      t(a.promisedFor) - t(b.promisedFor) ||
      t(a.madeOn) - t(b.madeOn) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
  for (const p of ordered) {
    let kept = zero();
    for (const r of byCustomer.get(p.customerId) ?? []) {
      if (!lt(kept, p.amount)) break;
      if (t(r.receivedOn) < t(p.madeOn) || t(r.receivedOn) > t(p.promisedFor)) continue;
      if (!isPositive(r.left)) continue;
      const need = sub(p.amount, kept);
      const take = lt(r.left, need) ? r.left : need;
      r.left = sub(r.left, take);
      kept = add(kept, take);
    }
    const status: PromiseStatus = gte(kept, p.amount)
      ? "KEPT"
      : t(p.promisedFor) < t(today)
        ? "BROKEN"
        : "OPEN";
    result.set(p.id, { status, kept, short: sub(p.amount, kept) });
  }
  return result;
}

export type PromiseCheck =
  | { ok: true }
  | {
      ok: false;
      error: "NOT_POSITIVE" | "MORE_THAN_2_DECIMALS" | "MADE_IN_FUTURE" | "DUE_BEFORE_MADE";
    };

/** Rules for logging a promise: positive amount, ≤ 2 decimals, made today or earlier, due on/after made. */
export function checkPromise(
  p: { amount: Decimal; madeOn: Date; promisedFor: Date },
  today: Date
): PromiseCheck {
  if (!isPositive(p.amount)) return { ok: false, error: "NOT_POSITIVE" };
  if (p.amount.decimalPlaces() > 2) return { ok: false, error: "MORE_THAN_2_DECIMALS" };
  if (t(p.madeOn) > t(today)) return { ok: false, error: "MADE_IN_FUTURE" };
  if (t(p.promisedFor) < t(p.madeOn)) return { ok: false, error: "DUE_BEFORE_MADE" };
  return { ok: true };
}
