import { describe, it, expect } from "vitest";
import { CustomerInput, VendorInput } from "@/lib/validation/parties";
import { parseAmountInput } from "@/lib/money";

describe("parseAmountInput (shared by every money form)", () => {
  it("reads Indian and Western commas exactly", () => {
    expect(parseAmountInput("1,50,000.50")?.toFixed(2)).toBe("150000.50");
    expect(parseAmountInput(" 1500 ")?.toFixed(2)).toBe("1500.00");
    expect(parseAmountInput("0")?.toFixed(2)).toBe("0.00");
  });
  it("refuses exponents, signs, symbols, 3 decimals and overflow", () => {
    for (const bad of ["1e3", "-5", "+5", "₹500", "10.005", "", ".5", "1,000,000,000,000"]) {
      expect(parseAmountInput(bad)).toBeNull();
    }
    expect(parseAmountInput("999999999999.99")?.toFixed(2)).toBe("999999999999.99");
  });
});

describe("CustomerInput", () => {
  it("keeps long credit days from older records (up to 10 years)", () => {
    expect(CustomerInput.safeParse({ name: "A", creditTerms: "400" }).success).toBe(true);
    expect(CustomerInput.safeParse({ name: "A", creditTerms: "4000" }).success).toBe(false);
  });
  it("refuses a credit limit the database can't hold", () => {
    expect(CustomerInput.safeParse({ name: "A", creditLimit: "1000000000000" }).success).toBe(
      false
    );
  });
});

describe("VendorInput", () => {
  it("agreed payment days need a written agreement", () => {
    const r = VendorInput.safeParse({
      name: "V",
      hasWrittenAgreement: "no",
      agreedCreditDays: "120",
    });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].message).toMatch(/need a written agreement/);
    expect(
      VendorInput.safeParse({ name: "V", hasWrittenAgreement: "", agreedCreditDays: "30" }).success
    ).toBe(false);
    expect(
      VendorInput.safeParse({ name: "V", hasWrittenAgreement: "yes", agreedCreditDays: "30" })
        .success
    ).toBe(true);
    expect(VendorInput.safeParse({ name: "V", hasWrittenAgreement: "no" }).success).toBe(true);
  });
});
