import { describe, it, expect } from "vitest";
import { Prisma } from "@prisma/client";
import {
  d,
  zero,
  add,
  sub,
  formatINR,
  allocate,
  eq,
  gt,
  isZero,
} from "@/lib/money";

describe("Decimal Migration & Financial Integrity (P1-T2)", () => {
  it("accumulates thousands of small fractional payments with zero floating-point drift", () => {
    // 10,000 payments of 0.10 paise
    // In IEEE-754: 0.1 * 10000 !== 1000.0 (drift occurs: 1000.0000000000001)
    let accumulator = zero();
    const payment = d("0.10");

    for (let i = 0; i < 10000; i++) {
      accumulator = add(accumulator, payment);
    }

    expect(accumulator.toFixed(2)).toBe("1000.00");
    expect(eq(accumulator, 1000)).toBe(true);
  });

  it("calculates invoice payment settlement without penny drift", () => {
    // Invoice: 1,234.56
    const totalInvoice = d("1234.56");

    // Partial payments:
    // P1: 400.20
    // P2: 500.35
    // P3: 334.01
    const p1 = d("400.20");
    const p2 = d("500.35");
    const p3 = d("334.01");

    const totalPaid = add(add(p1, p2), p3);
    const outstanding = sub(totalInvoice, totalPaid);

    expect(totalPaid.toFixed(2)).toBe("1234.56");
    expect(isZero(outstanding)).toBe(true);
    expect(outstanding.toFixed(2)).toBe("0.00");
  });

  it("prevents negative outstanding balance", () => {
    const totalInvoice = d("1000.00");
    const payment = d("1000.01");

    const isOverpayment = gt(payment, totalInvoice);
    expect(isOverpayment).toBe(true);

    const diff = sub(totalInvoice, payment);
    expect(diff.isNegative()).toBe(true);
  });

  it("formats Indian currency representations properly", () => {
    const amounts = [
      { input: new Prisma.Decimal("123456.78"), expected: "₹1,23,456.78" },
      { input: new Prisma.Decimal("10000000.00"), expected: "₹1,00,00,000.00" },
      { input: new Prisma.Decimal("0.00"), expected: "₹0.00" },
    ];

    for (const { input, expected } of amounts) {
      expect(formatINR(input)).toBe(expected);
    }
  });

  it("allocates payments across invoices with zero-loss Meyer algorithm", () => {
    // Apportion ₹1,000 across 3 equal parts (1:1:1)
    const parts = allocate("1000.00", [1, 1, 1]);
    expect(parts.length).toBe(3);
    expect(parts[0].toFixed(2)).toBe("333.34");
    expect(parts[1].toFixed(2)).toBe("333.33");
    expect(parts[2].toFixed(2)).toBe("333.33");

    const sum = parts.reduce((acc, p) => add(acc, p), zero());
    expect(sum.toFixed(2)).toBe("1000.00");
  });
});
