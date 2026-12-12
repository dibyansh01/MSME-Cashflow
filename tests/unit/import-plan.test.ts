import { describe, expect, it } from "vitest";
import { d } from "@/lib/money";
import { parseDateOnly } from "@/lib/utils/date";
import type { Bill } from "@/lib/domain/imports/bills";
import { billKey, partyKey, planBillImport } from "@/lib/domain/imports/plan";

const day = (s: string) => parseDateOnly(s)!;
const bill = (
  row: number,
  party: string,
  ref: string,
  amount: string,
  billDate: string | null = "2026-11-01"
): Bill => ({
  row,
  party,
  ref,
  billDate: billDate ? day(billDate) : null,
  dueDate: day("2026-12-01"),
  amount: d(amount),
  dueFrom: "due column",
});
const none = { existingParties: new Map<string, string>(), existingBillKeys: new Set<string>() };

describe("partyKey / billKey", () => {
  it("normalises case, spaces and trailing dots", () => {
    expect(partyKey("  Gupta   Hardware. ")).toBe("gupta hardware");
    expect(billKey(bill(1, "Gupta Hardware", " INV/0412 ", "1"))).toBe("gupta hardware|inv/0412");
  });
  it("without a reference: party + bill date (or due date) + amount", () => {
    expect(billKey(bill(1, "Gupta", "", "1500"))).toBe("gupta|2026-11-01|1500.00");
    expect(billKey(bill(1, "Gupta", "", "1500", null))).toBe("gupta|due 2026-12-01|1500.00");
  });
});

describe("planBillImport", () => {
  it("ready rows, new vs existing party, total exact", () => {
    const p = planBillImport({
      bills: [
        bill(5, "Gupta Hardware", "A1", "1,85,000.00".replace(/,/g, "")),
        bill(6, "New Co", "B1", "0.10"),
        bill(7, "Gupta hardware", "A2", "0.20"),
      ],
      skipped: [],
      existingParties: new Map([["gupta hardware", "cust-1"]]),
      existingBillKeys: new Set(),
    });
    expect(p.readyCount).toBe(3);
    expect(p.readyTotal.toFixed(2)).toBe("185000.30");
    expect(p.newParties).toBe(1);
    expect(p.rows.map((r) => [r.rowNumber, r.status, r.data?.partyId, r.message])).toEqual([
      [5, "READY", "cust-1", null],
      [6, "READY", null, "new party"],
      [7, "READY", "cust-1", null],
    ]);
  });

  it("already imported → DUPLICATE (re-uploading the same file adds nothing)", () => {
    const p = planBillImport({
      ...none,
      bills: [bill(2, "Gupta", "A1", "100")],
      skipped: [],
      existingBillKeys: new Set(["gupta|a1"]),
    });
    expect(p.rows[0].status).toBe("DUPLICATE");
    expect(p.readyCount).toBe(0);
    expect(p.readyTotal.toFixed(2)).toBe("0.00");
  });

  it("same bill twice in one file → second is an ERROR, first stays READY", () => {
    const p = planBillImport({
      ...none,
      bills: [bill(2, "Gupta", "A1", "100"), bill(3, "GUPTA", "a1", "50")],
      skipped: [],
    });
    expect(p.rows.map((r) => r.status)).toEqual(["READY", "ERROR"]);
    expect(p.rows[1].message).toMatch(/same bill number as row 2/);
    expect(p.readyTotal.toFixed(2)).toBe("100.00");
  });

  it("parser skips: advances are SKIPPED, unreadable rows are ERRORs; rows sorted by line", () => {
    const p = planBillImport({
      ...none,
      bills: [bill(9, "Gupta", "A1", "1")],
      skipped: [
        { row: 8, reason: "advance / on-account or zero balance, not counted" },
        { row: 4, reason: "can't read the due date (use dd-mm-yyyy); bill NOT counted" },
      ],
    });
    expect(p.rows.map((r) => [r.rowNumber, r.status])).toEqual([
      [4, "ERROR"],
      [8, "SKIPPED"],
      [9, "READY"],
    ]);
  });

  it("identical bills without a reference are separate bills (#2), not errors; flagged", () => {
    const p = planBillImport({
      ...none,
      bills: [bill(2, "Gupta", "", "10000"), bill(3, "Gupta", "", "10000")],
      skipped: [],
    });
    expect(p.rows.map((r) => [r.status, r.data?.billKey])).toEqual([
      ["READY", "gupta|2026-11-01|10000.00"],
      ["READY", "gupta|2026-11-01|10000.00#2"],
    ]);
    expect(p.rows[0].message).toMatch(/no bill number/);
    expect(p.readyTotal.toFixed(2)).toBe("20000.00");
    // Next week: the same two bills are duplicates, a third identical one is new.
    const next = planBillImport({
      ...none,
      bills: [
        bill(2, "Gupta", "", "10000"),
        bill(3, "Gupta", "", "10000"),
        bill(4, "Gupta", "", "10000"),
      ],
      skipped: [],
      existingBillKeys: new Set(["gupta|2026-11-01|10000.00", "gupta|2026-11-01|10000.00#2"]),
    });
    expect(next.rows.map((r) => r.status)).toEqual(["DUPLICATE", "DUPLICATE", "READY"]);
  });

  it("two spellings of one new party count as one new party", () => {
    const p = planBillImport({
      ...none,
      bills: [bill(2, "Om Sai Ent.", "A", "1"), bill(3, "om  sai ent", "B", "1")],
      skipped: [],
    });
    expect(p.newParties).toBe(1);
  });

  it("empty file → nothing ready", () => {
    expect(planBillImport({ ...none, bills: [], skipped: [] })).toMatchObject({
      rows: [],
      readyCount: 0,
      newParties: 0,
    });
  });
});
