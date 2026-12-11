import { describe, expect, it } from "vitest";
import { customerPosition } from "@/lib/domain/receivables/position";

const f = (p: ReturnType<typeof customerPosition>) => ({
  owes: p.owes.toFixed(2),
  onAccount: p.onAccount.toFixed(2),
  net: p.net.toFixed(2),
  overLimit: p.overLimit,
});

describe("customerPosition", () => {
  it("docs example: owes 1,50,000 on two invoices, 20,000 on account → net 1,30,000", () => {
    expect(
      f(
        customerPosition({
          outstanding: ["100000.00", "50000.00"],
          onAccount: "20000.00",
          creditLimit: "125000.00",
        })
      )
    ).toEqual({ owes: "150000.00", onAccount: "20000.00", net: "130000.00", overLimit: true });
  });

  it("paid ahead → negative net", () => {
    expect(f(customerPosition({ outstanding: [], onAccount: "5000.00" }))).toEqual({
      owes: "0.00",
      onAccount: "5000.00",
      net: "-5000.00",
      overLimit: false,
    });
  });

  it("limit: equal is not over; no limit set is never over; zero limit with money owed is over", () => {
    expect(
      customerPosition({ outstanding: ["100.00"], onAccount: "0", creditLimit: "100.00" }).overLimit
    ).toBe(false);
    expect(
      customerPosition({ outstanding: ["100.01"], onAccount: "0", creditLimit: null }).overLimit
    ).toBe(false);
    expect(
      customerPosition({ outstanding: ["0.01"], onAccount: "0", creditLimit: "0" }).overLimit
    ).toBe(true);
  });

  it("paise exact: 0.10 + 0.20 − 0.05", () => {
    expect(f(customerPosition({ outstanding: ["0.10", "0.20"], onAccount: "0.05" })).net).toBe(
      "0.25"
    );
  });
});
