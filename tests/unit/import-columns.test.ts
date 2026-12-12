import { describe, expect, it } from "vitest";
import { checkColumns, findHeader, headerSignature, looksLikeHeadings, parseBills, sampleRows, type Cell } from "@/lib/domain/imports/bills";
import { formatINR } from "@/lib/money";
import { parseDateOnly } from "@/lib/utils/date";

// A layout the automatic header search doesn't know (headings in Hinglish, amount as "Bakaya Rs").
const rows: Cell[][] = [
  ["Sharma Traders", null, null, null],
  ["Khata", "Bill", "Bakaya Rs", "Mudat"],
  ["Gupta Hardware", "INV/1", "1,85,000.00", "12-10-2026"],
  ["Mehta Steel", "INV/2", "64,500.50", "19-11-2026"],
  ["Total", null, "2,49,500.50", null],
];
const opts = { kind: "receivable" as const, asOf: parseDateOnly("2026-12-07")!, defaultCreditDays: 30 };
const columns = { headerRow: 1, cols: { party: 0, ref: 1, amount: 2, dueDate: 3 } };

describe("column choice (P3-T1b)", () => {
  it("the automatic search can't read this layout; the chosen columns can", () => {
    expect(findHeader(rows)).toBeNull();
    expect(parseBills(rows, opts).ok).toBe(false);
    const r = parseBills(rows, { ...opts, columns });
    if (!r.ok) throw new Error(r.error);
    expect(r.bills.map((b) => [b.party, b.ref, formatINR(b.amount)])).toEqual([
      ["Gupta Hardware", "INV/1", "₹1,85,000.00"],
      ["Mehta Steel", "INV/2", "₹64,500.50"],
    ]);
    expect(r.bills[0].dueFrom).toBe("due column");
  });
  it("header signature: normalised cells, trailing empties dropped; same layout, same signature", () => {
    expect(headerSignature(rows[1])).toBe("khata|bill|bakaya rs|mudat");
    expect(headerSignature(["  KHATA ", "Bill", "Bakaya  Rs", "Mudat", null, ""])).toBe("khata|bill|bakaya rs|mudat");
    expect(headerSignature([null, ""])).toBe("");
  });
  it("checks the choice: heading row, party and amount required, columns in the file, no column twice", () => {
    expect(checkColumns(rows, columns)).toBeNull();
    expect(checkColumns(rows, { headerRow: 9, cols: columns.cols })).toMatch(/heading/);
    expect(checkColumns(rows, { headerRow: 1, cols: { amount: 2 } })).toMatch(/party name/);
    expect(checkColumns(rows, { headerRow: 1, cols: { party: 0 } })).toMatch(/amount/);
    expect(checkColumns(rows, { headerRow: 1, cols: { party: 0, amount: 7 } })).toMatch(/isn't in the file/);
    expect(checkColumns(rows, { headerRow: 1, cols: { party: 0, amount: 0 } })).toMatch(/one thing only/);
    expect(parseBills(rows, { ...opts, columns: { headerRow: 1, cols: { party: 0 } } })).toEqual({
      ok: false,
      error: "Choose the column with the amount.",
    });
  });
  it("sample rows for the picker are text, dates readable", () => {
    const s = sampleRows([["Party", new Date(Date.UTC(2026, 9, 12))], [null, "x"]]);
    expect(s).toEqual([["Party", "12 Oct 2026"], ["", "x"]]);
  });
});

describe("what may be remembered (review)", () => {
  it("only a row of headings, never a line of data", () => {
    expect(looksLikeHeadings(rows[1])).toBe(true);
    expect(looksLikeHeadings(rows[2])).toBe(false); // has an amount and a date
    expect(looksLikeHeadings(["Gupta", "2026"])).toBe(false);
    expect(looksLikeHeadings(["Party", new Date()])).toBe(false);
    expect(looksLikeHeadings([null, " "])).toBe(false);
  });
  it("signature is at most 500 characters and never splits a character", () => {
    const sig = headerSignature(["🙂".repeat(600)]);
    expect(Array.from(sig)).toHaveLength(500);
    expect(sig.endsWith("🙂")).toBe(true);
  });
  it("heading row bound: row 20 is past the rows searched", () => {
    const many: Cell[][] = Array.from({ length: 25 }, () => ["Party", "Amount"]);
    expect(checkColumns(many, { headerRow: 19, cols: { party: 0, amount: 1 } })).toBeNull();
    expect(checkColumns(many, { headerRow: 20, cols: { party: 0, amount: 1 } })).toMatch(/heading/);
    expect(checkColumns(many, { headerRow: 1, cols: { party: 0, amount: 1.5 } })).toMatch(/isn't in the file/);
  });
});
