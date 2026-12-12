/**
 * PX-T1 pilot (throwaway): simplified Weekly Cash Plan (spec D4/D7) from outstanding bills.
 * Pure. No payment history is available from an outstanding export, so every customer gets
 * the same lag (D4a fallback). No 43B(h)/ITC clocks: those rules are not CA-approved yet
 * (docs/domain/compliance-rules.md), so they must not appear in a customer-facing plan.
 */
import { add, gt, gte, lt, mul, sub, zero, type Decimal } from "@/lib/money";
import { addDays, diffDays, formatDateOnly, mondayOf } from "@/lib/utils/date";
import type { Bill } from "@/lib/domain/imports/bills";

export const WEEKS = 13;

export type Commitment = { name: string; amount: Decimal; dayOfMonth: number };

export type PlanOptions = {
  /** Days after the due date a customer usually pays (median). D4a default +15. */
  lagDays: number;
  /** Slower assumption for the conservative series (stands in for P80). */
  conservativeLagDays: number;
  /** Overdue bills are expected at least this many days from today (D4b rule 3). */
  minDaysForOverdue: number;
  /** Balance below this is a shortfall. Default 0. */
  safetyBalance: Decimal;
  /** Only for the assumptions text: credit days used when a bill had no due date. */
  defaultCreditDays: number;
};

export const DEFAULT_OPTIONS: PlanOptions = {
  lagDays: 15,
  conservativeLagDays: 30,
  minDaysForOverdue: 7,
  safetyBalance: zero(),
  defaultCreditDays: 30,
};

export type Week = {
  start: Date;
  receipts: Decimal;
  receiptsConservative: Decimal;
  payments: Decimal;
  commitments: Decimal;
  closing: Decimal;
  closingConservative: Decimal;
};

export type ChaseItem = {
  party: string;
  overdue: Decimal;
  totalOpen: Decimal;
  oldestDaysOverdue: number;
  bills: number;
};

export type PayItem = {
  party: string;
  ref: string;
  dueDate: Date;
  amount: Decimal;
  daysOverdue: number;
};

export type More = { count: number; amount: Decimal };

export const CHASE_ROWS = 10;
export const PAY_ROWS = 12;

const moreOf = (amounts: Decimal[]): More => ({
  count: amounts.length,
  amount: amounts.reduce((s, a) => add(s, a), zero()),
});

export type Shortfall = { weekIndex: number; weekStart: Date; amount: Decimal } | null;

export type PilotPlan = {
  asOf: Date;
  bankBalance: Decimal;
  weeks: Week[];
  shortfall: Shortfall;
  shortfallConservative: Shortfall;
  chase: ChaseItem[];
  /** Rows not shown in the PDF tables (still in every total). */
  chaseMore: More;
  pay: PayItem[];
  payMore: More;
  totals: {
    receivables: Decimal;
    receivablesOverdue: Decimal;
    payables: Decimal;
    payablesOverdue: Decimal;
    receiptsAfterHorizon: Decimal;
    paymentsAfterHorizon: Decimal;
  };
  assumptions: string[];
};

/** D4b: expected receipt date for one open invoice, given a lag. */
export function expectedReceiptDate(
  dueDate: Date,
  asOf: Date,
  lagDays: number,
  minDaysForOverdue: number
): Date {
  const daysOverdue = diffDays(dueDate, asOf);
  if (daysOverdue > 0) {
    return addDays(asOf, Math.max(lagDays - daysOverdue, minDaysForOverdue));
  }
  return addDays(dueDate, lagDays); // due today or later, so never before today
}

/** Monthly commitment dates from `from` (inclusive) to `to` (exclusive). Day 31 → month end. */
export function commitmentDates(dayOfMonth: number, from: Date, to: Date): Date[] {
  const out: Date[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth();
  for (;;) {
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const date = new Date(Date.UTC(y, m, Math.min(dayOfMonth, lastDay)));
    if (date >= to) return out;
    if (date >= from) out.push(date);
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
}

function weekIndex(start: Date, date: Date): number {
  return Math.floor(diffDays(start, date) / 7);
}

function findShortfall(
  weeks: Week[],
  key: "closing" | "closingConservative",
  safety: Decimal
): Shortfall {
  const i = weeks.findIndex((w) => lt(w[key], safety));
  return i < 0
    ? null
    : { weekIndex: i, weekStart: weeks[i].start, amount: sub(safety, weeks[i][key]) };
}

export function buildPilotPlan(input: {
  asOf: Date;
  bankBalance: Decimal;
  receivables: Bill[];
  payables: Bill[];
  commitments: Commitment[];
  options?: Partial<PlanOptions>;
}): PilotPlan {
  const opt = { ...DEFAULT_OPTIONS, ...input.options };
  const { asOf } = input;
  const start = mondayOf(asOf);
  const end = addDays(start, WEEKS * 7);

  const weeks: Week[] = Array.from({ length: WEEKS }, (_, i) => ({
    start: addDays(start, i * 7),
    receipts: zero(),
    receiptsConservative: zero(),
    payments: zero(),
    commitments: zero(),
    closing: zero(),
    closingConservative: zero(),
  }));

  let receivables = zero();
  let receivablesOverdue = zero();
  let receiptsAfterHorizon = zero();
  for (const bill of input.receivables) {
    receivables = add(receivables, bill.amount);
    if (diffDays(bill.dueDate, asOf) > 0) receivablesOverdue = add(receivablesOverdue, bill.amount);

    const i = weekIndex(
      start,
      expectedReceiptDate(bill.dueDate, asOf, opt.lagDays, opt.minDaysForOverdue)
    );
    if (i < WEEKS) weeks[i].receipts = add(weeks[i].receipts, bill.amount);
    else receiptsAfterHorizon = add(receiptsAfterHorizon, bill.amount);

    const c = weekIndex(
      start,
      expectedReceiptDate(bill.dueDate, asOf, opt.conservativeLagDays, opt.minDaysForOverdue)
    );
    if (c < WEEKS) weeks[c].receiptsConservative = add(weeks[c].receiptsConservative, bill.amount);
  }

  let payables = zero();
  let payablesOverdue = zero();
  let paymentsAfterHorizon = zero();
  for (const bill of input.payables) {
    payables = add(payables, bill.amount);
    const overdue = diffDays(bill.dueDate, asOf) > 0;
    if (overdue) payablesOverdue = add(payablesOverdue, bill.amount);
    const i = weekIndex(start, overdue ? asOf : bill.dueDate);
    if (i < WEEKS) weeks[i].payments = add(weeks[i].payments, bill.amount);
    else paymentsAfterHorizon = add(paymentsAfterHorizon, bill.amount);
  }

  for (const c of input.commitments) {
    for (const date of commitmentDates(c.dayOfMonth, asOf, end)) {
      const i = weekIndex(start, date);
      weeks[i].commitments = add(weeks[i].commitments, c.amount);
    }
  }

  let running = input.bankBalance;
  let runningC = input.bankBalance;
  for (const w of weeks) {
    const out = add(w.payments, w.commitments);
    running = sub(add(running, w.receipts), out);
    runningC = sub(add(runningC, w.receiptsConservative), out);
    w.closing = running;
    w.closingConservative = runningC;
  }

  // Chase list (D7 §3): per customer, ranked by Σ amount × days overdue.
  const byParty = new Map<string, ChaseItem & { score: Decimal }>();
  for (const bill of input.receivables) {
    const days = diffDays(bill.dueDate, asOf);
    const item = byParty.get(bill.party) ?? {
      party: bill.party,
      overdue: zero(),
      totalOpen: zero(),
      oldestDaysOverdue: 0,
      bills: 0,
      score: zero(),
    };
    item.totalOpen = add(item.totalOpen, bill.amount);
    item.bills += 1;
    if (days > 0) {
      item.overdue = add(item.overdue, bill.amount);
      item.oldestDaysOverdue = Math.max(item.oldestDaysOverdue, days);
      item.score = add(item.score, mul(bill.amount, days));
    }
    byParty.set(bill.party, item);
  }
  const allChase = [...byParty.values()]
    .filter((p) => gt(p.overdue, 0))
    .sort((a, b) =>
      gt(a.score, b.score) ? -1 : gt(b.score, a.score) ? 1 : a.party.localeCompare(b.party)
    )
    .map(({ score: _score, ...rest }) => rest);
  const chase = allChase.slice(0, CHASE_ROWS);
  const chaseMore = moreOf(allChase.slice(CHASE_ROWS).map((c) => c.overdue));

  // Pay list (D7 §4, without legal clocks): overdue or due in the next 14 days.
  const payBy = addDays(asOf, 14);
  const allPay = input.payables
    .filter((b) => b.dueDate <= payBy)
    .map((b) => ({
      party: b.party,
      ref: b.ref,
      dueDate: b.dueDate,
      amount: b.amount,
      daysOverdue: Math.max(diffDays(b.dueDate, asOf), 0),
    }))
    .sort(
      (a, b) => a.dueDate.getTime() - b.dueDate.getTime() || (gte(a.amount, b.amount) ? -1 : 1)
    );
  const pay = allPay.slice(0, PAY_ROWS);
  const payMore = moreOf(allPay.slice(PAY_ROWS).map((p) => p.amount));

  const estimatedDue = [...input.receivables, ...input.payables].filter(
    (b) => b.dueFrom === "bill date + credit days"
  ).length;

  const assumptions = [
    `Customers pay ${opt.lagDays} days after the due date; "pay slowly" uses ${opt.conservativeLagDays} days (a fixed stand-in until payment history is available).`,
    `Overdue invoices are expected no sooner than ${opt.minDaysForOverdue} days from ${formatDateOnly(asOf)}; none are written off.`,
    "Vendor bills are paid on their due date; overdue bills in week 1.",
    input.commitments.length
      ? `Fixed monthly payments: ${input.commitments.map((c) => c.name).join(", ")}.`
      : "No fixed monthly payments (salary, rent, EMI) were given; the plan leaves them out.",
    "Advances, on-account amounts and credit balances are not counted.",
    ...(estimatedDue
      ? [
          `${estimatedDue} bill(s) had no due date; due date taken as bill date + ${opt.defaultCreditDays} days.`,
        ]
      : []),
    "Only bills open today are counted. New sales and purchases after today are not, so later weeks look tighter than they will be.",
  ];

  return {
    asOf,
    bankBalance: input.bankBalance,
    weeks,
    shortfall: findShortfall(weeks, "closing", opt.safetyBalance),
    shortfallConservative: findShortfall(weeks, "closingConservative", opt.safetyBalance),
    chase,
    chaseMore,
    pay,
    payMore,
    totals: {
      receivables,
      receivablesOverdue,
      payables,
      payablesOverdue,
      receiptsAfterHorizon,
      paymentsAfterHorizon,
    },
    assumptions,
  };
}
