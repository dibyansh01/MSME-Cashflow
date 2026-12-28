/**
 * 13-week cash forecast v1 (P4-T3, spec D4b–D4e). Pure: the caller loads the rows.
 *
 *   weeks        = 13 weeks of Monday–Sunday, the first one holding today (IST calendar dates).
 *   opening      = cash today (latest balance per account, cash.ts); ₹0 when none is entered.
 *   receipts     = each open invoice's outstanding amount on its expected date (D4b), after the
 *                  customer's money on account (already in the bank) is set against their invoices
 *                  oldest due first:
 *                  1. trusted promises first (customer keeps ≥ 60% of ≥ 3 decided promises): the open
 *                     promises' remaining amounts on their dates, to the named invoice first, then to
 *                     the customer's invoices oldest due first; a promise larger than what is owed
 *                     only covers what is owed;
 *                  2. the rest: not overdue → max(today, due + median lag);
 *                     overdue → today + max(median lag − days overdue, 7).
 *                  Careful line: P80 lag; promised amounts not before the promise date either.
 *                  A promise naming an invoice that is no longer open is not used.
 *   payments     = each open vendor bill on its due date; overdue bills today (D4d without the
 *                  legal clocks: those rules are not CA-approved yet).
 *   commitments  = active commitments' due dates after the bank balance date (from today when there
 *                  is none) to the last day; those before today fall in the first week.
 *   closing      = opening + Σ receipts − Σ payments − Σ commitments, week by week.
 *   shortfall    = the first week whose closing is below the safety balance (default ₹0):
 *                  amount = safety − that closing; worst = the largest gap over the 13 weeks.
 * Anything expected after the 13th week is reported apart, not lost.
 *
 * Worked example: docs/domain/forecast.md "Forecast v1" (also the golden test in tests/unit/forecast.test.ts).
 */
import { add, gt, lt, sub, zero, type Decimal } from "@/lib/money";
import { addDays, diffDays, mondayOf } from "@/lib/utils/date";
import {
  DEFAULT_MEDIAN_LAG,
  DEFAULT_P80_LAG,
  type Behaviour,
} from "@/lib/domain/receivables/behaviour";
import { dueDatesBetween, type CommitmentSchedule } from "./commitments";

export const WEEKS = 13;
/** An overdue invoice is expected at the earliest this many days from today (D4b rule 3). */
export const MIN_DAYS_FOR_OVERDUE = 7;

export type OpenInvoice = { id: string; customerId: string; dueDate: Date; outstanding: Decimal };
/** An OPEN promise (promised date today or later) and what is still to come of it. */
export type OpenPromise = {
  customerId: string;
  invoiceId: string | null;
  promisedFor: Date;
  remaining: Decimal;
};
export type OpenBill = { id: string; vendorId: string; dueDate: Date; outstanding: Decimal };
export type ForecastCommitment = CommitmentSchedule & { amount: Decimal; active: boolean };
export type LagSource = Behaviour["source"];

export type ForecastWeek = {
  start: Date;
  end: Date;
  receipts: Decimal;
  receiptsConservative: Decimal;
  payments: Decimal;
  commitments: Decimal;
  closing: Decimal;
  closingConservative: Decimal;
};

export type Shortfall = {
  weekIndex: number;
  weekStart: Date;
  amount: Decimal;
  worst: Decimal;
} | null;

export type Forecast = {
  today: Date;
  opening: Decimal;
  /** Date of the bank balance used; null when none is entered. */
  openingAsOf: Date | null;
  openingStale: boolean;
  weeks: ForecastWeek[];
  safety: Decimal;
  shortfall: Shortfall;
  shortfallConservative: Shortfall;
  afterHorizon: { receipts: Decimal; receiptsConservative: Decimal; payments: Decimal };
  /** Customers whose promised dates were used. */
  promisesUsedFor: number;
  /** Customers with open promises that were not relied on (kept too few). */
  promisesIgnoredFor: number;
  /** Customers owing money, by where their payment lag came from. */
  lagSources: Record<LagSource, number>;
  /** Money on account set against open invoices. */
  onAccountUsed: Decimal;
};

/** D4b rules 2–3: when an amount of this invoice is expected, for a given lag. */
export function expectedReceiptDate(dueDate: Date, today: Date, lagDays: number): Date {
  const daysOverdue = diffDays(dueDate, today);
  if (daysOverdue > 0) return addDays(today, Math.max(lagDays - daysOverdue, MIN_DAYS_FOR_OVERDUE));
  const expected = addDays(dueDate, lagDays);
  return expected < today ? today : expected;
}

const minDec = (a: Decimal, b: Decimal) => (lt(a, b) ? a : b);

/**
 * Trusted promises spread over the customer's open invoices: returns the promised pieces and what
 * is left of each invoice. Named invoice first, then oldest due first; dates in promise order.
 */
export function applyPromises(
  invoices: readonly OpenInvoice[],
  promises: readonly OpenPromise[]
): { pieces: { invoiceId: string; on: Date; amount: Decimal }[]; left: Map<string, Decimal> } {
  const left = new Map(invoices.map((i) => [i.id, i.outstanding]));
  const oldestFirst = [...invoices].sort(
    (a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.id.localeCompare(b.id)
  );
  const pieces: { invoiceId: string; on: Date; amount: Decimal }[] = [];
  const take = (invoiceId: string, on: Date, want: Decimal): Decimal => {
    const have = left.get(invoiceId);
    if (!have || !gt(have, 0) || !gt(want, 0)) return want;
    const amount = minDec(have, want);
    left.set(invoiceId, sub(have, amount));
    pieces.push({ invoiceId, on, amount });
    return sub(want, amount);
  };
  const byDate = [...promises].sort((a, b) => a.promisedFor.getTime() - b.promisedFor.getTime());
  for (const p of byDate) {
    // Named an invoice that is no longer open (paid, credited, written off): don't move it to others.
    if (p.invoiceId && !left.has(p.invoiceId)) continue;
    let rest = p.invoiceId ? take(p.invoiceId, p.promisedFor, p.remaining) : p.remaining;
    for (const inv of oldestFirst) {
      if (!gt(rest, 0)) break;
      rest = take(inv.id, p.promisedFor, rest);
    }
  }
  return { pieces, left };
}

/** Money on account set against invoices, oldest due first; returns what is left owing. */
export function netOnAccount(
  invoices: readonly OpenInvoice[],
  onAccount: Decimal
): { invoices: OpenInvoice[]; used: Decimal } {
  let rest = onAccount;
  const out: OpenInvoice[] = [];
  const oldestFirst = [...invoices].sort(
    (a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.id.localeCompare(b.id)
  );
  for (const inv of oldestFirst) {
    const used = gt(rest, 0) ? minDec(rest, inv.outstanding) : zero();
    rest = sub(rest, used);
    if (gt(sub(inv.outstanding, used), 0))
      out.push({ ...inv, outstanding: sub(inv.outstanding, used) });
  }
  return {
    invoices: out,
    used: gt(onAccount, 0) ? sub(onAccount, gt(rest, 0) ? rest : zero()) : zero(),
  };
}

function findShortfall(
  weeks: readonly ForecastWeek[],
  key: "closing" | "closingConservative",
  safety: Decimal
): Shortfall {
  const i = weeks.findIndex((w) => lt(w[key], safety));
  if (i < 0) return null;
  let worst = zero();
  for (const w of weeks) {
    const gap = sub(safety, w[key]);
    if (gt(gap, worst)) worst = gap;
  }
  return { weekIndex: i, weekStart: weeks[i].start, amount: sub(safety, weeks[i][key]), worst };
}

export function buildForecast(input: {
  today: Date;
  cash: { total: Decimal; asOf: Date; stale: boolean } | null;
  invoices: readonly OpenInvoice[];
  promises: readonly OpenPromise[];
  behaviour: ReadonlyMap<string, Behaviour>;
  /** Money each customer has on account (received, not yet applied). */
  onAccount?: ReadonlyMap<string, Decimal>;
  bills: readonly OpenBill[];
  commitments: readonly ForecastCommitment[];
  safety?: Decimal;
}): Forecast {
  const { today } = input;
  const start = mondayOf(today);
  const lastDay = addDays(start, WEEKS * 7 - 1);
  const safety = input.safety ?? zero();
  const weeks: ForecastWeek[] = Array.from({ length: WEEKS }, (_, i) => ({
    start: addDays(start, i * 7),
    end: addDays(start, i * 7 + 6),
    receipts: zero(),
    receiptsConservative: zero(),
    payments: zero(),
    commitments: zero(),
    closing: zero(),
    closingConservative: zero(),
  }));
  const after = { receipts: zero(), receiptsConservative: zero(), payments: zero() };
  const weekOf = (on: Date) => Math.max(0, Math.floor(diffDays(start, on) / 7));
  const put = (
    on: Date,
    amount: Decimal,
    key: "receipts" | "receiptsConservative" | "payments"
  ) => {
    const i = weekOf(on);
    if (i < WEEKS) weeks[i][key] = add(weeks[i][key], amount);
    else after[key] = add(after[key], amount);
  };

  // Receipts, customer by customer.
  const invoicesOf = new Map<string, OpenInvoice[]>();
  for (const inv of input.invoices) {
    if (!gt(inv.outstanding, 0)) continue;
    const list = invoicesOf.get(inv.customerId);
    if (list) list.push(inv);
    else invoicesOf.set(inv.customerId, [inv]);
  }
  const promisesOf = new Map<string, OpenPromise[]>();
  for (const p of input.promises) {
    if (p.promisedFor < today || !gt(p.remaining, 0)) continue;
    const list = promisesOf.get(p.customerId);
    if (list) list.push(p);
    else promisesOf.set(p.customerId, [p]);
  }
  let promisesUsedFor = 0;
  let promisesIgnoredFor = 0;
  let onAccountUsed = zero();
  const lagSources: Record<LagSource, number> = { CUSTOMER: 0, SEGMENT: 0, ORG: 0, DEFAULT: 0 };
  for (const [customerId, owed] of invoicesOf) {
    const netted = netOnAccount(owed, input.onAccount?.get(customerId) ?? zero());
    onAccountUsed = add(onAccountUsed, netted.used);
    const invs = netted.invoices;
    if (!invs.length) continue;
    const b = input.behaviour.get(customerId);
    lagSources[b?.source ?? "DEFAULT"]++;
    const median = b?.medianLag ?? DEFAULT_MEDIAN_LAG;
    const p80 = b?.p80Lag ?? DEFAULT_P80_LAG;
    const promised = promisesOf.get(customerId) ?? [];
    let left = new Map(invs.map((i) => [i.id, i.outstanding]));
    if (promised.length && b?.promises.trusted) {
      const applied = applyPromises(invs, promised);
      const dueOf = new Map(invs.map((i) => [i.id, i.dueDate]));
      for (const piece of applied.pieces) {
        put(piece.on, piece.amount, "receipts");
        // Careful: not before the promise, and not before the slow case either.
        const slow = expectedReceiptDate(dueOf.get(piece.invoiceId)!, today, p80);
        put(slow > piece.on ? slow : piece.on, piece.amount, "receiptsConservative");
      }
      left = applied.left;
      if (applied.pieces.length) promisesUsedFor++;
    } else if (promised.length) promisesIgnoredFor++;
    for (const inv of invs) {
      const rest = left.get(inv.id)!;
      if (!gt(rest, 0)) continue;
      put(expectedReceiptDate(inv.dueDate, today, median), rest, "receipts");
      put(expectedReceiptDate(inv.dueDate, today, p80), rest, "receiptsConservative");
    }
  }

  // Vendor bills: on the due date, overdue ones today.
  for (const bill of input.bills) {
    if (!gt(bill.outstanding, 0)) continue;
    put(diffDays(bill.dueDate, today) > 0 ? today : bill.dueDate, bill.outstanding, "payments");
  }

  // Commitments due after the bank balance date (not in it yet), or from today without one;
  // beyond the 13 weeks they are not counted at all.
  const commitFrom = input.cash && input.cash.asOf < today ? addDays(input.cash.asOf, 1) : today;
  for (const c of input.commitments) {
    if (!c.active) continue;
    for (const on of dueDatesBetween(c, commitFrom, lastDay)) {
      const i = weekOf(on);
      weeks[i].commitments = add(weeks[i].commitments, c.amount);
    }
  }

  const opening = input.cash?.total ?? zero();
  let running = opening;
  let careful = opening;
  for (const w of weeks) {
    const out = add(w.payments, w.commitments);
    running = sub(add(running, w.receipts), out);
    careful = sub(add(careful, w.receiptsConservative), out);
    w.closing = running;
    w.closingConservative = careful;
  }

  return {
    today,
    opening,
    openingAsOf: input.cash?.asOf ?? null,
    openingStale: input.cash?.stale ?? false,
    weeks,
    safety,
    shortfall: findShortfall(weeks, "closing", safety),
    shortfallConservative: findShortfall(weeks, "closingConservative", safety),
    afterHorizon: after,
    promisesUsedFor,
    promisesIgnoredFor,
    lagSources,
    onAccountUsed,
  };
}

/** What the forecast assumed, in plain words, for the page and the weekly plan (D4e). */
export function forecastAssumptions(
  f: Forecast,
  fmt: { money: (x: Decimal) => string; date: (x: Date) => string }
): string[] {
  const out: string[] = [];
  if (!f.openingAsOf)
    out.push(
      "No bank balance entered, so it starts from ₹0. Enter today's balance on Cash & Commitments."
    );
  else {
    const age = diffDays(f.openingAsOf, f.today);
    out.push(
      `Starts from cash ${fmt.money(f.opening)} as on ${fmt.date(f.openingAsOf)}` +
        (f.openingStale
          ? ` (${age} days old: money received or paid since then is missing, so update the balance).`
          : ".")
    );
  }
  const s = f.lagSources;
  const pooled = s.SEGMENT + s.ORG;
  out.push(
    "Customers pay as they usually do (days after the due date); the careful line uses their slow case. " +
      [
        s.CUSTOMER && `${s.CUSTOMER} customer(s) from their own paid invoices`,
        pooled && `${pooled} from similar customers`,
        s.DEFAULT &&
          `${s.DEFAULT} with no history, assumed ${DEFAULT_MEDIAN_LAG} days late (careful ${DEFAULT_P80_LAG})`,
      ]
        .filter(Boolean)
        .join("; ") +
      "."
  );
  if (gt(f.onAccountUsed, 0))
    out.push(
      `${fmt.money(f.onAccountUsed)} customers paid in advance (on account) is already in the bank, so it is taken off what they owe.`
    );
  out.push(
    `Overdue invoices are expected ${MIN_DAYS_FOR_OVERDUE} days from today at the earliest, never dropped, so very old dues all land in the next couple of weeks.`
  );
  if (f.promisesUsedFor)
    out.push(
      `Promised dates are used for ${f.promisesUsedFor} customer(s) who keep most promises (the careful line waits for their slow case).`
    );
  if (f.promisesIgnoredFor)
    out.push(
      `Promises of ${f.promisesIgnoredFor} customer(s) are not relied on: too few kept so far.`
    );
  out.push("Vendor bills are paid on their due date; overdue bills this week.");
  out.push(
    f.openingAsOf
      ? "Salary, rent and other commitments as entered, from the day after the bank balance date; any already due are in the first week."
      : "Salary, rent and other commitments as entered, from today."
  );
  out.push(
    "New sales and new bills from today on are not included. Only week-end balances are checked, not dips within a week."
  );
  out.push(
    "An overdraft or cash-credit limit is not counted: below ₹0 means you are using the limit."
  );
  if (gt(f.afterHorizon.receipts, 0) || gt(f.afterHorizon.payments, 0))
    out.push(
      `Expected after these 13 weeks, not shown: ${fmt.money(f.afterHorizon.receipts)} in, ${fmt.money(f.afterHorizon.payments)} of bills out.`
    );
  return out;
}
