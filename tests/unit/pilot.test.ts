// PX-T1 pilot script (tools/pilot): parser, plan maths, date helpers.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { d } from "@/lib/money";
import {
  addDays,
  diffDays,
  formatDateOnly,
  mondayOf,
  parseDateOnly,
  todayIST,
} from "@/lib/utils/date";
import { findHeader, parseAmount, parseBills, type Bill } from "@/lib/domain/imports/bills";
import { parseCsv } from "@/lib/imports/readRows";
import { buildPilotPlan, commitmentDates, expectedReceiptDate } from "@/tools/pilot/plan";
import { parseCommitments } from "@/tools/pilot/weekly-plan";
import { renderPlanPdf } from "@/tools/pilot/pdf";

const day = (s: string) => parseDateOnly(s)!;
const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const bill = (party: string, due: string, amount: string, ref = ""): Bill => ({
  row: 0,
  party,
  ref,
  billDate: null,
  dueDate: day(due),
  amount: d(amount),
  dueFrom: "due column",
});

describe("calendar date helpers", () => {
  it("parses Indian and Tally formats, never mm/dd", () => {
    expect(iso(day("07-12-2026"))).toBe("2026-12-07");
    expect(iso(day("7/12/26"))).toBe("2026-12-07");
    expect(iso(day("1-Apr-26"))).toBe("2026-04-01");
    expect(iso(day("01-Apr-2026"))).toBe("2026-04-01");
    expect(iso(day("2026-12-07"))).toBe("2026-12-07");
    expect(parseDateOnly("31-02-2026")).toBeNull(); // no such day
    expect(parseDateOnly("12-31-2026")).toBeNull(); // US order rejected
    expect(parseDateOnly("soon")).toBeNull();
  });

  it("today is the India date even when UTC is still on the previous day", () => {
    // 20:00 UTC on 6 Dec = 01:30 IST on 7 Dec
    expect(iso(todayIST(new Date("2026-12-06T20:00:00Z")))).toBe("2026-12-07");
  });

  it("mondayOf, addDays, diffDays", () => {
    expect(iso(mondayOf(day("2026-12-13")))).toBe("2026-12-07"); // Sunday → previous Monday
    expect(iso(mondayOf(day("2026-12-07")))).toBe("2026-12-07");
    expect(diffDays(day("2026-12-01"), day("2026-12-07"))).toBe(6);
    expect(iso(addDays(day("2026-12-30"), 3))).toBe("2027-01-02");
    expect(formatDateOnly(day("2026-12-07"))).toBe("07 Dec 2026");
  });
});

describe("pilot parser", () => {
  it("reads Indian amounts with Dr/Cr: natural side positive, other side negative", () => {
    expect(parseAmount("1,23,456.78 Dr", "receivable")!.toFixed(2)).toBe("123456.78");
    expect(parseAmount("25,000.00 Cr", "receivable")!.toFixed(2)).toBe("-25000.00");
    expect(parseAmount("4,20,000.00 Cr", "payable")!.toFixed(2)).toBe("420000.00");
    expect(parseAmount("500", "payable")!.toFixed(2)).toBe("500.00");
    expect(parseAmount("n/a", "receivable")).toBeNull();
  });

  it("finds the header below title rows", () => {
    const rows = parseCsv(readFileSync("tools/pilot/fixtures/receivables.csv", "utf8"));
    const h = findHeader(rows)!;
    expect(h.row).toBe(3);
    expect(h.cols).toMatchObject({
      billDate: 0,
      ref: 1,
      party: 2,
      amount: 3,
      dueDate: 4,
      overdue: 5,
    });
  });

  it("parses the sample Tally export: skips the advance and the total row", () => {
    const rows = parseCsv(readFileSync("tools/pilot/fixtures/receivables.csv", "utf8"));
    const r = parseBills(rows, {
      kind: "receivable",
      asOf: day("2026-12-07"),
      defaultCreditDays: 30,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bills).toHaveLength(9);
    expect(r.skipped).toEqual([
      { row: 14, reason: "advance / on-account or zero balance, not counted" },
    ]);
    const total = r.bills.reduce((s, b) => s.plus(b.amount), d(0));
    // Tally's Grand Total (12,36,550.50) nets the 25,000.00 Cr advance; open Dr bills = 12,61,550.50
    expect(total.toFixed(2)).toBe("1261550.50");
  });

  it("falls back to overdue days, then bill date + credit days", () => {
    const rows = [
      ["Party", "Amount", "Overdue", "Date"],
      ["A", "100", "10", null],
      ["B", "200", null, "01-11-2026"],
      ["C", "300", null, null],
    ];
    const r = parseBills(rows, {
      kind: "receivable",
      asOf: day("2026-12-07"),
      defaultCreditDays: 30,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.bills.map((b) => [b.party, iso(b.dueDate), b.dueFrom])).toEqual([
      ["A", "2026-11-27", "overdue days"],
      ["B", "2026-12-01", "bill date + credit days"],
    ]);
    expect(r.skipped).toEqual([{ row: 4, reason: "no due date, overdue days or bill date" }]);
  });

  it("reports a missing header plainly", () => {
    const r = parseBills([["foo", "bar"]], {
      kind: "payable",
      asOf: day("2026-12-07"),
      defaultCreditDays: 30,
    });
    expect(r.ok).toBe(false);
  });

  it("parses quoted CSV fields with commas and doubled quotes", () => {
    expect(parseCsv('a,"1,00,000.00 Dr","say ""hi"""\r\nb,,c')).toEqual([
      ["a", "1,00,000.00 Dr", 'say "hi"'],
      ["b", null, "c"],
    ]);
  });

  it("reads the commitments file and rejects a bad day", () => {
    const rows = parseCsv(readFileSync("tools/pilot/fixtures/commitments.csv", "utf8"));
    expect(parseCommitments(rows).map((c) => [c.name, c.amount.toFixed(2), c.dayOfMonth])).toEqual([
      ["Salaries", "280000.00", 1],
      ["Factory rent", "85000.00", 5],
      ["Machine loan EMI", "42500.00", 10],
    ]);
    expect(() =>
      parseCommitments([
        ["name", "amount", "day"],
        ["Rent", "1", "32"],
      ])
    ).toThrow(/1–31/);
  });
});

describe("pilot plan (spec D4b, simplified)", () => {
  const asOf = day("2026-12-07"); // a Monday

  it("expected receipt: not yet due → due + lag; overdue → at least 7 days out", () => {
    expect(iso(expectedReceiptDate(day("2026-12-10"), asOf, 15, 7))).toBe("2026-12-25");
    // 5 days overdue: today + max(15 − 5, 7) = +10
    expect(iso(expectedReceiptDate(day("2026-12-02"), asOf, 15, 7))).toBe("2026-12-17");
    // 56 days overdue: today + 7, never dropped
    expect(iso(expectedReceiptDate(day("2026-10-12"), asOf, 15, 7))).toBe("2026-12-14");
  });

  it("monthly commitments: day 31 falls on the month end; only dates from today", () => {
    const dates = commitmentDates(31, day("2026-12-07"), day("2027-03-08")).map(iso);
    expect(dates).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
    expect(commitmentDates(1, day("2026-12-07"), day("2027-01-02")).map(iso)).toEqual([
      "2027-01-01",
    ]);
  });

  it("hand-computed 13-week example with a shortfall", () => {
    // Bank 1,00,000.00
    // Receivable 50,000.00 due 10 Dec → expected 25 Dec (week 3, index 2); slow: 09 Jan (index 4)
    // Payable 1,20,000.00 overdue → week 1 (index 0)
    // Rent 10,000.00 on day 5 → 05 Jan (index 4), 05 Feb (index 8), 05 Mar (index 12)
    const plan = buildPilotPlan({
      asOf,
      bankBalance: d("100000.00"),
      receivables: [bill("Kaveri", "2026-12-10", "50000.00")],
      payables: [bill("JSW", "2026-12-01", "120000.00", "J1")],
      commitments: [{ name: "Rent", amount: d("10000.00"), dayOfMonth: 5 }],
    });
    const closing = plan.weeks.map((w) => w.closing.toFixed(2));
    expect(closing[0]).toBe("-20000.00"); // 1,00,000 − 1,20,000
    expect(closing[1]).toBe("-20000.00");
    expect(closing[2]).toBe("30000.00"); // + 50,000
    expect(closing[4]).toBe("20000.00"); // − rent
    expect(closing[8]).toBe("10000.00");
    expect(closing[12]).toBe("0.00");
    expect(plan.weeks[4].closingConservative.toFixed(2)).toBe("20000.00");
    expect(plan.weeks[3].closingConservative.toFixed(2)).toBe("-20000.00");
    expect(plan.shortfall).toMatchObject({ weekIndex: 0 });
    expect(plan.shortfall!.amount.toFixed(2)).toBe("20000.00");
    expect(plan.shortfallConservative!.weekIndex).toBe(0);
    expect(plan.pay.map((p) => [p.party, p.daysOverdue])).toEqual([["JSW", 6]]);
    expect(plan.totals.payablesOverdue.toFixed(2)).toBe("120000.00");
    expect(plan.chase).toEqual([]); // nothing overdue from customers
  });

  it("chase list ranks by amount × days overdue and excludes customers with nothing overdue", () => {
    const plan = buildPilotPlan({
      asOf,
      bankBalance: d("0"),
      receivables: [
        bill("Big recent", "2026-12-02", "300000.00"), // 3,00,000 × 5 = 15,00,000
        bill("Small old", "2026-09-28", "20000.00"), //   20,000 × 70 = 14,00,000
        bill("Small old", "2026-12-20", "5000.00"), // not overdue, counts in total open
        bill("Not due", "2026-12-20", "999999.00"),
      ],
      payables: [],
      commitments: [],
    });
    expect(
      plan.chase.map((c) => [
        c.party,
        c.overdue.toFixed(2),
        c.totalOpen.toFixed(2),
        c.oldestDaysOverdue,
      ])
    ).toEqual([
      ["Big recent", "300000.00", "300000.00", 5],
      ["Small old", "20000.00", "25000.00", 70],
    ]);
  });

  it("bills beyond 13 weeks are reported, not dropped", () => {
    const plan = buildPilotPlan({
      asOf,
      bankBalance: d("0"),
      receivables: [bill("Later", "2027-06-01", "1000.00")],
      payables: [bill("Later V", "2027-06-01", "400.00")],
      commitments: [],
    });
    expect(plan.totals.receiptsAfterHorizon.toFixed(2)).toBe("1000.00");
    expect(plan.totals.paymentsAfterHorizon.toFixed(2)).toBe("400.00");
    expect(plan.shortfall).toBeNull();
  });

  it("empty data: no crash, no shortfall with zero balance, still renders a PDF", () => {
    const plan = buildPilotPlan({
      asOf,
      bankBalance: d("0"),
      receivables: [],
      payables: [],
      commitments: [],
    });
    expect(plan.weeks).toHaveLength(13);
    expect(plan.shortfall).toBeNull();
    const pdf = renderPlanPdf(plan, "Empty Co");
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
  });
});

describe("pilot parser: cross-review regressions", () => {
  const asOf = day("2026-12-07");
  const opts = { kind: "receivable" as const, asOf, defaultCreditDays: 30 };

  it("prefers Pending Amount over an earlier original Amount column", () => {
    const rows = [
      ["Party", "Amount", "Pending Amount", "Due on"],
      ["Gupta", "90,000.00", "50,000.00 Dr", "10-12-2026"],
    ];
    const r = parseBills(rows, opts);
    if (!r.ok) throw new Error(r.error);
    expect(r.bills[0].amount.toFixed(2)).toBe("50000.00");
  });

  it("skips a row whose date can't be read instead of estimating it", () => {
    const rows = [
      ["Party", "Pending Amount", "Due on", "Date", "Overdue by days"],
      ["US date", "100", "12/13/2026", "01-11-2026", null],
      ["Words", "100", "Dec 5 2026", null, null],
      ["Bad overdue", "100", null, null, "about a week"],
      ["Days suffix", "100", null, null, "56 days"],
    ];
    const r = parseBills(rows, opts);
    if (!r.ok) throw new Error(r.error);
    expect(r.bills.map((b) => [b.party, iso(b.dueDate)])).toEqual([["Days suffix", "2026-10-12"]]);
    expect(r.skipped.map((s) => s.row)).toEqual([2, 3, 4]);
    expect(r.skipped[0].reason).toMatch(/can't read the due date/);
  });

  it("ignores opening/closing balance and sub-total rows even when they carry dates", () => {
    const rows = [
      ["Date", "Party's Name", "Pending Amount", "Due on"],
      ["01-04-2026", "Opening Balance", "5,00,000.00 Dr", "01-04-2026"],
      ["01-11-2026", "Gupta", "1,000.00 Dr", "01-12-2026"],
      [null, "Sub Total", "5,01,000.00 Dr", "01-12-2026"],
      [null, "Closing Balance", "5,01,000.00 Dr", "01-12-2026"],
    ];
    const r = parseBills(rows, opts);
    if (!r.ok) throw new Error(r.error);
    expect(r.bills.map((b) => b.party)).toEqual(["Gupta"]);
  });

  it("commitments: negative or non-numeric amounts are refused with the row number", () => {
    expect(() =>
      parseCommitments([
        ["name", "amount", "day"],
        ["Refund", "-500", "3"],
      ])
    ).toThrow(/row 2: amount must be above zero/);
    expect(() =>
      parseCommitments([
        ["name", "amount", "day"],
        ["Rent", "lots", "3"],
      ])
    ).toThrow(/row 2: amount is not a number/);
  });

  it("plan: hidden rows are summed, and estimated due dates are stated", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      ...bill(`V${String(i).padStart(2, "0")}`, "2026-12-01", "100.00"),
    }));
    const est: Bill = { ...bill("Est", "2026-12-20", "50.00"), dueFrom: "bill date + credit days" };
    const plan = buildPilotPlan({
      asOf,
      bankBalance: d("0"),
      receivables: [...many, est],
      payables: many,
      commitments: [],
    });
    expect(plan.chase).toHaveLength(10);
    expect(plan.chaseMore.count).toBe(5);
    expect(plan.chaseMore.amount.toFixed(2)).toBe("500.00");
    expect(plan.pay).toHaveLength(12);
    expect(plan.payMore.count).toBe(3);
    expect(plan.payMore.amount.toFixed(2)).toBe("300.00");
    expect(plan.assumptions.join(" ")).toMatch(/1 bill\(s\) had no due date; .* \+ 30 days/);
  });
});
