import { describe, it, expect } from "vitest";
import {
  checkAllocation,
  oldestFirst,
  suggestAllocation,
  type OpenInvoice,
} from "@/lib/domain/receivables/allocation";
import { d } from "@/lib/money";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const inv = (
  id: string,
  due: string,
  outstanding: string,
  customerId = "c1",
  issued = due
): OpenInvoice => ({
  id,
  customerId,
  dueDate: day(due),
  invoiceDate: day(issued),
  outstanding: d(outstanding),
});
const lines = (r: { invoiceId: string; amount: { toFixed(n: number): string } }[]) =>
  r.map((l) => [l.invoiceId, l.amount.toFixed(2)]);

// Three open invoices for one customer, deliberately out of order.
const open = [
  inv("B", "2026-11-15", "5900.00"),
  inv("A", "2026-10-31", "11800.00"),
  inv("C", "2026-12-15", "2360.00"),
];

describe("suggestAllocation (oldest due first)", () => {
  it("fills the oldest invoice first, then the next, part-paying the last one reached", () => {
    // ₹15,000: A (11,800) in full, B gets the remaining 3,200, C nothing
    expect(lines(suggestAllocation(d("15000"), open))).toEqual([
      ["A", "11800.00"],
      ["B", "3200.00"],
    ]);
  });

  it("exact total settles everything; more than the total leaves the rest on account", () => {
    expect(lines(suggestAllocation(d("20060"), open))).toEqual([
      ["A", "11800.00"],
      ["B", "5900.00"],
      ["C", "2360.00"],
    ]);
    const more = suggestAllocation(d("25000"), open);
    const used = more.reduce((s, l) => s.plus(l.amount), d("0"));
    expect(used.toFixed(2)).toBe("20060.00"); // 4,940 stays on account
  });

  it("nothing available, no invoices, or settled invoices → no lines", () => {
    expect(suggestAllocation(d("0"), open)).toEqual([]);
    expect(suggestAllocation(d("1000"), [])).toEqual([]);
    expect(suggestAllocation(d("1000"), [inv("Z", "2026-01-01", "0.00")])).toEqual([]);
  });

  it("paise are kept exactly (no floating point)", () => {
    const r = suggestAllocation(d("0.30"), [
      inv("A", "2026-01-01", "0.10"),
      inv("B", "2026-01-02", "0.10"),
      inv("C", "2026-01-03", "0.10"),
    ]);
    expect(lines(r)).toEqual([
      ["A", "0.10"],
      ["B", "0.10"],
      ["C", "0.10"],
    ]);
  });

  it("same due date: older invoice date first, then id, so the order never changes", () => {
    const same = [
      inv("Y", "2026-11-30", "100", "c1", "2026-11-02"),
      inv("X", "2026-11-30", "100", "c1", "2026-11-02"),
      inv("W", "2026-11-30", "100", "c1", "2026-11-05"),
      inv("V", "2026-11-30", "100", "c1", "2026-11-01"),
    ];
    expect(oldestFirst(same).map((i) => i.id)).toEqual(["V", "X", "Y", "W"]);
  });
});

describe("checkAllocation", () => {
  const ok = (r: ReturnType<typeof checkAllocation>) => {
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return [r.total.toFixed(2), r.unallocated.toFixed(2)];
  };
  const err = (r: ReturnType<typeof checkAllocation>) => (r.ok ? "OK" : r.error.code);

  it("a valid split: total used and what stays on account", () => {
    const r = checkAllocation(
      d("10000"),
      [
        { invoiceId: "A", amount: d("6000") },
        { invoiceId: "C", amount: d("2360") },
      ],
      open,
      "c1"
    );
    expect(ok(r)).toEqual(["8360.00", "1640.00"]);
  });

  it("no lines: the whole receipt stays on account (an advance)", () => {
    expect(ok(checkAllocation(d("5000"), [], open, "c1"))).toEqual(["0.00", "5000.00"]);
  });

  it("refuses more than the invoice's outstanding, naming the outstanding", () => {
    const r = checkAllocation(d("10000"), [{ invoiceId: "C", amount: d("2360.01") }], open, "c1");
    expect(r.ok).toBe(false);
    if (!r.ok && r.error.code === "EXCEEDS_INVOICE")
      expect(r.error.outstanding.toFixed(2)).toBe("2360.00");
    else throw new Error("expected EXCEEDS_INVOICE");
  });

  it("refuses lines that together use more than the receipt", () => {
    const r = checkAllocation(
      d("10000"),
      [
        { invoiceId: "A", amount: d("8000") },
        { invoiceId: "B", amount: d("2000.01") },
      ],
      open,
      "c1"
    );
    expect(err(r)).toBe("EXCEEDS_RECEIPT");
  });

  it("refuses zero, negative, more than 2 decimals, the same invoice twice", () => {
    expect(err(checkAllocation(d("100"), [{ invoiceId: "A", amount: d("0") }], open, "c1"))).toBe(
      "NOT_POSITIVE"
    );
    expect(err(checkAllocation(d("100"), [{ invoiceId: "A", amount: d("-5") }], open, "c1"))).toBe(
      "NOT_POSITIVE"
    );
    expect(
      err(checkAllocation(d("100"), [{ invoiceId: "A", amount: d("1.005") }], open, "c1"))
    ).toBe("MORE_THAN_2_DECIMALS");
    expect(
      err(
        checkAllocation(
          d("100"),
          [
            { invoiceId: "A", amount: d("10") },
            { invoiceId: "A", amount: d("10") },
          ],
          open,
          "c1"
        )
      )
    ).toBe("DUPLICATE_INVOICE");
  });

  it("refuses an unknown invoice and another customer's invoice", () => {
    expect(
      err(checkAllocation(d("100"), [{ invoiceId: "nope", amount: d("10") }], open, "c1"))
    ).toBe("INVOICE_NOT_FOUND");
    const others = [...open, inv("D", "2026-10-01", "500", "c2")];
    expect(
      err(checkAllocation(d("100"), [{ invoiceId: "D", amount: d("10") }], others, "c1"))
    ).toBe("NOT_THIS_CUSTOMER");
  });

  it("the suggestion always passes the check", () => {
    for (const amt of ["0.01", "100", "11800", "15000", "20060", "99999.99"]) {
      const s = suggestAllocation(d(amt), open);
      expect(checkAllocation(d(amt), s, open, "c1").ok).toBe(true);
    }
  });
});
