import { describe, expect, it } from "vitest";
import { addMonthsClamped, commitmentsDue, dueDatesBetween, HORIZON_DAYS, nextDueOn, type CommitmentSchedule } from "@/lib/domain/cashflow/commitments";
import { cashPosition, STALE_AFTER_DAYS } from "@/lib/domain/cashflow/cash";
import { d, formatINR } from "@/lib/money";
import { parseDateOnly } from "@/lib/utils/date";

const D = (s: string) => parseDateOnly(s)!;
const iso = (dt: Date) => dt.toISOString().slice(0, 10);
const sched = (frequency: CommitmentSchedule["frequency"], first: string, ends?: string): CommitmentSchedule => ({
  frequency,
  firstDueOn: D(first),
  endsOn: ends ? D(ends) : null,
});

describe("commitment due dates", () => {
  it("monthly on the 31st clamps to month end and never drifts (worked example)", () => {
    expect(dueDatesBetween(sched("MONTHLY", "2027-01-31"), D("2027-01-01"), D("2027-04-30")).map(iso)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
    expect(iso(addMonthsClamped(D("2028-01-31"), 1))).toBe("2028-02-29"); // leap year
  });
  it("yearly 29 Feb falls on 28 Feb in other years", () => {
    expect(dueDatesBetween(sched("YEARLY", "2024-02-29"), D("2025-01-01"), D("2028-12-31")).map(iso)).toEqual([
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
  });
  it("weekly and quarterly from a start long ago, only inside the window", () => {
    expect(dueDatesBetween(sched("WEEKLY", "2020-01-06"), D("2026-12-28"), D("2027-01-17")).map(iso)).toEqual([
      "2026-12-28",
      "2027-01-04",
      "2027-01-11",
    ]);
    expect(dueDatesBetween(sched("QUARTERLY", "2026-04-07"), D("2026-12-28"), D("2027-07-31")).map(iso)).toEqual([
      "2027-01-07",
      "2027-04-07",
      "2027-07-07",
    ]);
  });
  it("once; ends-on is inclusive; nothing before the start or after the end", () => {
    expect(dueDatesBetween(sched("ONCE", "2027-02-10"), D("2027-01-01"), D("2027-03-31")).map(iso)).toEqual(["2027-02-10"]);
    expect(dueDatesBetween(sched("ONCE", "2026-12-01"), D("2027-01-01"), D("2027-03-31"))).toEqual([]);
    expect(
      dueDatesBetween(sched("MONTHLY", "2026-10-05", "2027-02-05"), D("2026-12-28"), D("2027-06-30")).map(iso)
    ).toEqual(["2027-01-05", "2027-02-05"]);
    expect(dueDatesBetween(sched("MONTHLY", "2027-05-01"), D("2027-01-01"), D("2027-03-31"))).toEqual([]);
  });
  it("next due date", () => {
    expect(iso(nextDueOn(sched("MONTHLY", "2026-01-31"), D("2026-12-28"))!)).toBe("2026-12-31");
    expect(iso(nextDueOn(sched("ONCE", "2029-06-01"), D("2026-12-28"))!)).toBe("2029-06-01");
    expect(nextDueOn(sched("MONTHLY", "2026-01-05", "2026-12-05"), D("2026-12-28"))).toBeNull();
    expect(iso(nextDueOn(sched("YEARLY", "2025-03-31"), D("2026-12-28"))!)).toBe("2027-03-31");
    expect(iso(nextDueOn(sched("WEEKLY", "2026-12-21"), D("2026-12-28"))!)).toBe("2026-12-28"); // due today
  });
});

describe("cash today", () => {
  const e = (id: string, accountLabel: string, asOf: string, balance: string, createdAt = "2026-12-01T10:00:00Z") => ({
    id,
    accountLabel,
    asOf: D(asOf),
    balance: d(balance),
    createdAt: new Date(createdAt),
  });
  it("worked example: latest per account, summed; as old as the stalest account", () => {
    const p = cashPosition(
      [
        e("1", "HDFC current", "2026-12-27", "400000.00", "2026-12-27T09:00:00Z"),
        e("2", "hdfc  Current ", "2026-12-27", "420000.00", "2026-12-27T15:00:00Z"),
        e("3", "HDFC current", "2026-12-20", "999999.00"),
        e("4", "SBI CC", "2026-12-18", "-150000.00"),
      ],
      D("2026-12-28")
    )!;
    expect(formatINR(p.total)).toBe("₹2,70,000.00");
    expect(p.accounts.map((a) => [a.accountLabel, formatINR(a.balance), a.entryId])).toEqual([
      ["hdfc  Current", "₹4,20,000.00", "2"],
      ["SBI CC", "-₹1,50,000.00", "4"],
    ]);
    expect(iso(p.asOf)).toBe("2026-12-18");
    expect(p.ageDays).toBe(10);
    expect(p.stale).toBe(true);
  });
  it("fresh at exactly the limit; future-dated entries ignored; nothing entered → null", () => {
    const today = D("2026-12-28");
    const p = cashPosition([e("1", "Main", "2026-12-21", "5000.00"), e("2", "Main", "2027-01-02", "1.00")], today)!;
    expect(p.ageDays).toBe(STALE_AFTER_DAYS);
    expect(p.stale).toBe(false);
    expect(formatINR(p.total)).toBe("₹5,000.00");
    expect(cashPosition([], today)).toBeNull();
    expect(cashPosition([e("2", "Main", "2027-01-02", "1.00")], today)).toBeNull();
  });
});

describe("commitments in the 13-week horizon", () => {
  const today = D("2026-12-28");
  const end = new Date(today.getTime() + (HORIZON_DAYS - 1) * 86400000);
  const c = (frequency: CommitmentSchedule["frequency"], first: string, amount: string, active = true, ends?: string) => ({
    ...sched(frequency, first, ends),
    amount: d(amount),
    active,
  });
  it("worked example; both ends inclusive; stopped and ended ones left out", () => {
    expect(iso(end)).toBe("2027-03-28");
    const r = commitmentsDue([c("MONTHLY", "2027-01-31", "50000")], today, end);
    expect([formatINR(r.total), r.payments, r.commitments]).toEqual(["₹1,00,000.00", 2, 1]);
    const edges = commitmentsDue(
      [
        c("ONCE", "2026-12-28", "100"), // today
        c("ONCE", "2027-03-28", "200"), // last day
        c("ONCE", "2027-03-29", "400"), // just outside
        c("MONTHLY", "2026-01-05", "1000", false), // stopped
        c("MONTHLY", "2026-01-05", "2000", true, "2026-12-05"), // ended
      ],
      today,
      end
    );
    expect([formatINR(edges.total), edges.payments, edges.commitments]).toEqual(["₹300.00", 2, 2]);
    expect(commitmentsDue([], today, end).payments).toBe(0);
  });
});
