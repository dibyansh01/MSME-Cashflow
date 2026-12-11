import { describe, it, expect } from "vitest";
import {
  checkPromise,
  evaluatePromises,
  type PromiseFacts,
  type ReceiptFacts,
} from "@/lib/domain/receivables/promises";
import { d } from "@/lib/money";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const promise = (
  id: string,
  amount: string,
  madeOn: string,
  promisedFor: string,
  customerId = "c1"
): PromiseFacts => ({
  id,
  customerId,
  amount: d(amount),
  madeOn: day(madeOn),
  promisedFor: day(promisedFor),
});
const receipt = (amount: string, on: string, customerId = "c1"): ReceiptFacts => ({
  customerId,
  amount: d(amount),
  receivedOn: day(on),
});
const today = day("2026-12-11");
const outcome = (m: ReturnType<typeof evaluatePromises>, id: string) => {
  const o = m.get(id)!;
  return [o.status, o.kept.toFixed(2), o.short.toFixed(2)];
};

describe("evaluatePromises", () => {
  it("paid in full within the window → KEPT", () => {
    const m = evaluatePromises(
      [promise("p", "50000", "2026-12-01", "2026-12-05")],
      [receipt("50000", "2026-12-05")],
      today
    );
    expect(outcome(m, "p")).toEqual(["KEPT", "50000.00", "0.00"]);
  });

  it("paid a day late → BROKEN (the late money doesn't count)", () => {
    const m = evaluatePromises(
      [promise("p", "50000", "2026-12-01", "2026-12-05")],
      [receipt("50000", "2026-12-06")],
      today
    );
    expect(outcome(m, "p")).toEqual(["BROKEN", "0.00", "50000.00"]);
  });

  it("part paid by the date → BROKEN with the part shown", () => {
    const m = evaluatePromises(
      [promise("p", "50000", "2026-12-01", "2026-12-05")],
      [receipt("20000", "2026-12-03")],
      today
    );
    expect(outcome(m, "p")).toEqual(["BROKEN", "20000.00", "30000.00"]);
  });

  it("date not reached yet → OPEN (also when due today)", () => {
    const m = evaluatePromises(
      [
        promise("later", "1000", "2026-12-10", "2026-12-20"),
        promise("today", "1000", "2026-12-10", "2026-12-11"),
      ],
      [receipt("400", "2026-12-10")],
      today
    );
    expect(m.get("later")!.status).toBe("OPEN");
    expect(m.get("today")!.status).toBe("OPEN");
  });

  it("money received before the promise was made doesn't count", () => {
    const m = evaluatePromises(
      [promise("p", "1000", "2026-12-05", "2026-12-08")],
      [receipt("1000", "2026-12-04")],
      today
    );
    expect(m.get("p")!.status).toBe("BROKEN");
  });

  it("one receipt is never counted for two promises; earliest promised date is filled first", () => {
    const m = evaluatePromises(
      [
        promise("second", "1000", "2026-12-01", "2026-12-09"),
        promise("first", "1000", "2026-12-01", "2026-12-06"),
      ],
      [receipt("1500", "2026-12-05")],
      today
    );
    expect(outcome(m, "first")).toEqual(["KEPT", "1000.00", "0.00"]);
    expect(outcome(m, "second")).toEqual(["BROKEN", "500.00", "500.00"]);
  });

  it("several receipts add up; other customers' receipts don't count; paise exact", () => {
    const m = evaluatePromises(
      [promise("p", "0.30", "2026-12-01", "2026-12-05")],
      [
        receipt("0.10", "2026-12-02"),
        receipt("0.10", "2026-12-03"),
        receipt("0.10", "2026-12-04"),
        receipt("100", "2026-12-02", "c2"),
      ],
      today
    );
    expect(outcome(m, "p")).toEqual(["KEPT", "0.30", "0.00"]);
  });

  it("no promises → empty; no receipts → open or broken by date", () => {
    expect(evaluatePromises([], [receipt("1", "2026-12-01")], today).size).toBe(0);
    const m = evaluatePromises([promise("old", "1", "2026-11-01", "2026-11-02")], [], today);
    expect(m.get("old")!.status).toBe("BROKEN");
  });
});

describe("checkPromise", () => {
  const ok = { amount: d("100"), madeOn: day("2026-12-11"), promisedFor: day("2026-12-15") };
  it("accepts a normal promise and one due the same day", () => {
    expect(checkPromise(ok, today)).toEqual({ ok: true });
    expect(checkPromise({ ...ok, promisedFor: day("2026-12-11") }, today)).toEqual({ ok: true });
  });
  it("refuses zero, 3 decimals, made in the future, due before made", () => {
    expect(checkPromise({ ...ok, amount: d("0") }, today)).toEqual({
      ok: false,
      error: "NOT_POSITIVE",
    });
    expect(checkPromise({ ...ok, amount: d("1.005") }, today)).toEqual({
      ok: false,
      error: "MORE_THAN_2_DECIMALS",
    });
    expect(
      checkPromise({ ...ok, madeOn: day("2026-12-12"), promisedFor: day("2026-12-13") }, today)
    ).toEqual({
      ok: false,
      error: "MADE_IN_FUTURE",
    });
    expect(checkPromise({ ...ok, promisedFor: day("2026-12-10") }, today)).toEqual({
      ok: false,
      error: "DUE_BEFORE_MADE",
    });
  });
});
