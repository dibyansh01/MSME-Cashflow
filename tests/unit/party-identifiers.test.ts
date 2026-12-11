import { describe, it, expect } from "vitest";
import {
  checkGstin,
  checkUdyam,
  gstinCheckChar,
  normaliseId,
  panOfGstin,
} from "@/lib/domain/parties/identifiers";

// Publicly listed GSTINs (format examples), used only to test the check character.
const VALID = ["27AAPFU0939F1ZV", "29AAGCB7383J1Z4", "27AAACR5055K1Z7", "24AAACC1206D1ZM"];

describe("GSTIN", () => {
  it("accepts valid numbers, with spaces or lower case", () => {
    for (const g of VALID) expect(checkGstin(g)).toEqual({ ok: true, gstin: g });
    expect(checkGstin(" 27aapfu0939f1zv ")).toEqual({ ok: true, gstin: "27AAPFU0939F1ZV" });
    expect(checkGstin("27 AAPFU 0939 F1ZV").ok).toBe(true);
  });

  it("refuses a wrong check character (a one-character typo)", () => {
    expect(checkGstin("27AAPFU0939F1ZW")).toEqual({ ok: false, error: "CHECK_CHARACTER" });
    expect(checkGstin("27AAPFU0939F2ZV")).toEqual({ ok: false, error: "CHECK_CHARACTER" });
  });

  it("refuses wrong length and characters with a specific reason", () => {
    for (const bad of ["", "27AAPFU0939F1Z", "27AAPFU0939F1ZVX"]) {
      expect(checkGstin(bad)).toEqual({ ok: false, error: "LENGTH" });
    }
    for (const bad of ["2AAAPFU0939F1ZV", "27AAPFU0939F1Z-", "AB1234567890123"]) {
      expect(checkGstin(bad)).toEqual({ ok: false, error: "CHARACTERS" });
    }
  });

  it("accepts a special registration without a PAN in the middle (UN body) when its check character matches", () => {
    expect(checkGstin("0717UNO00157UNO")).toEqual({ ok: true, gstin: "0717UNO00157UNO" });
    expect(checkGstin("0717UNO00157UNP")).toEqual({ ok: false, error: "CHECK_CHARACTER" });
  });

  it("check character and PAN helpers", () => {
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
    expect(panOfGstin("27AAPFU0939F1ZV")).toBe("AAPFU0939F");
  });
});

describe("Udyam number", () => {
  it("accepts UDYAM-XX-00-0000000, normalised", () => {
    expect(checkUdyam("udyam-mh-26-0012345")).toEqual({ ok: true, udyam: "UDYAM-MH-26-0012345" });
  });
  it("refuses other shapes", () => {
    for (const bad of [
      "UDYAM-MH-26-001234",
      "UDYAM-M1-26-0012345",
      "UAM-MH-26-0012345",
      "MH260012345",
    ]) {
      expect(checkUdyam(bad).ok).toBe(false);
    }
  });
  it("normaliseId removes spaces and upper-cases", () => {
    expect(normaliseId(" ab c ")).toBe("ABC");
  });
});
