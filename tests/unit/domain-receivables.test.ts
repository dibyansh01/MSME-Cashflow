// P2-T1: lib/domain/receivables (aging, overdue, risk). ADR 0003: overdue uses the India date.
import { describe, it, expect } from "vitest";
import { d } from "@/lib/money";
import { agingBucket, daysOverdue, isOverdue } from "@/lib/domain/receivables/aging";
import { assessCustomerRisk, type RiskInvoice } from "@/lib/domain/receivables/risk";
import { todayIST } from "@/lib/utils/date";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const today = day("2026-12-07");

describe("daysOverdue / isOverdue", () => {
  it("due today is not overdue; yesterday is 1 day; tomorrow is −1", () => {
    expect(daysOverdue(day("2026-12-07"), today)).toBe(0);
    expect(daysOverdue(day("2026-12-06"), today)).toBe(1);
    expect(daysOverdue(day("2026-12-08"), today)).toBe(-1);
  });

  it("ignores the time part of a stored due date", () => {
    expect(daysOverdue(new Date("2026-12-06T23:59:59Z"), today)).toBe(1);
  });

  it("just after midnight IST (18:31 UTC the day before) a bill due yesterday is already overdue", () => {
    const istToday = todayIST(new Date("2026-12-06T18:31:00Z")); // 00:01 IST on 7 Dec
    expect(isOverdue({ outstanding: "100.00", dueDate: day("2026-12-06") }, istToday)).toBe(true);
  });

  it("a paid or zero-balance bill is never overdue", () => {
    expect(isOverdue({ outstanding: "0.00", dueDate: day("2026-01-01") }, today)).toBe(false);
    expect(isOverdue({ outstanding: d("0.01"), dueDate: day("2026-01-01") }, today)).toBe(true);
  });
});

describe("agingBucket", () => {
  it.each([
    [-5, "CURRENT"],
    [0, "CURRENT"],
    [1, "0-30"],
    [30, "0-30"],
    [31, "31-60"],
    [60, "31-60"],
    [61, "61-90"],
    [90, "61-90"],
    [91, "90+"],
  ] as const)("%i days → %s", (days, bucket) => {
    expect(agingBucket(days)).toBe(bucket);
  });
});

describe("assessCustomerRisk", () => {
  const inv = (
    due: string,
    amount: string,
    followUps: RiskInvoice["followUps"] = []
  ): RiskInvoice => ({
    outstandingAmount: d(amount),
    dueDate: day(due),
    followUps,
  });

  it("no invoices → LOW with zero outstanding", () => {
    const r = assessCustomerRisk([], today);
    expect(r).toMatchObject({ risk: "LOW", oldestDueDays: 0, brokenPromises: 0 });
    expect(r.totalOutstanding.toFixed(2)).toBe("0.00");
  });

  it("anything overdue → MEDIUM; sums outstanding exactly", () => {
    const r = assessCustomerRisk([inv("2026-12-01", "0.10"), inv("2026-12-20", "0.20")], today);
    expect(r.risk).toBe("MEDIUM");
    expect(r.oldestDueDays).toBe(6);
    expect(r.totalOutstanding.toFixed(2)).toBe("0.30");
  });

  it("more than 60 days overdue → HIGH (60 exactly is MEDIUM)", () => {
    expect(assessCustomerRisk([inv("2026-10-08", "1")], today).risk).toBe("MEDIUM"); // 60 d
    expect(assessCustomerRisk([inv("2026-10-07", "1")], today).risk).toBe("HIGH"); // 61 d
  });

  it("two broken promises → HIGH even if not long overdue; paid invoices are ignored", () => {
    const broken = { status: "PROMISED", nextFollowUpOn: day("2026-12-05") };
    const future = { status: "PROMISED", nextFollowUpOn: day("2026-12-10") };
    const r = assessCustomerRisk(
      [
        inv("2026-12-06", "500", [broken, future, broken]),
        inv("2026-11-01", "0", [broken, broken]), // paid: not counted
      ],
      today
    );
    expect(r.brokenPromises).toBe(2);
    expect(r.risk).toBe("HIGH");
  });

  it("a promise dated today is not broken yet; dated yesterday is", () => {
    const todayPromise = { status: "PROMISED", nextFollowUpOn: day("2026-12-07") };
    const yesterday = { status: "PROMISED", nextFollowUpOn: day("2026-12-06") };
    expect(assessCustomerRisk([inv("2026-12-10", "1", [todayPromise])], today).brokenPromises).toBe(
      0
    );
    expect(assessCustomerRisk([inv("2026-12-10", "1", [yesterday])], today).brokenPromises).toBe(1);
  });

  it("logged promises: broken share of decided ones; ≥ 2 broken and ≥ 50% → HIGH", () => {
    const owes = [inv("2026-12-10", "1000")]; // not overdue
    const two = assessCustomerRisk(owes, today, ["BROKEN", "BROKEN", "KEPT", "KEPT", "OPEN"]);
    expect(two).toMatchObject({
      brokenPromises: 2,
      keptPromises: 2,
      brokenPercent: 50,
      risk: "HIGH",
    });
    const mostlyKept = assessCustomerRisk(owes, today, [
      "BROKEN",
      "BROKEN",
      "KEPT",
      "KEPT",
      "KEPT",
    ]);
    expect(mostlyKept).toMatchObject({ brokenPercent: 40, risk: "LOW" });
    const oneBroken = assessCustomerRisk(owes, today, ["BROKEN"]);
    expect(oneBroken).toMatchObject({ brokenPercent: 100, risk: "LOW" });
    const onlyOpen = assessCustomerRisk(owes, today, ["OPEN", "OPEN"]);
    expect(onlyOpen).toMatchObject({ brokenPromises: 0, keptPromises: 0, brokenPercent: null });
  });

  it("legacy follow-up promises older than 180 days drop out, like logged ones", () => {
    const at180 = { status: "PROMISED", nextFollowUpOn: day("2026-06-10") }; // 180 days before 07 Dec
    const at181 = { status: "PROMISED", nextFollowUpOn: day("2026-06-09") };
    expect(assessCustomerRisk([inv("2026-12-06", "1", [at180, at181])], today).brokenPromises).toBe(
      1
    );
  });

  it("broken promises don't make a customer who owes nothing HIGH", () => {
    const r = assessCustomerRisk([inv("2026-11-01", "0")], today, ["BROKEN", "BROKEN", "BROKEN"]);
    expect(r).toMatchObject({ brokenPromises: 3, risk: "LOW" });
  });

  it("a follow-up with a logged promise isn't counted twice; legacy ones add to logged ones", () => {
    const linked = {
      status: "PROMISED",
      nextFollowUpOn: day("2026-12-05"),
      hasLoggedPromise: true,
    };
    const legacy = { status: "PROMISED", nextFollowUpOn: day("2026-12-05") };
    const r = assessCustomerRisk([inv("2026-12-06", "500", [linked, legacy])], today, ["BROKEN"]);
    expect(r).toMatchObject({
      brokenPromises: 2,
      keptPromises: 0,
      brokenPercent: 100,
      risk: "HIGH",
    });
  });
});
