import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/services/importReads";

describe("csvCell (error file, P3-T4)", () => {
  it("neutralises text that Excel would run as a formula", () => {
    expect(csvCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
    expect(csvCell("+91 98")).toBe("'+91 98");
    expect(csvCell("-x")).toBe("'-x");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tx")).toBe("'\tx");
  });
  it("leaves plain numbers, including negative ones, alone", () => {
    expect(csvCell("-25000.00")).toBe("-25000.00");
    expect(csvCell("185000")).toBe("185000");
    expect(csvCell(7)).toBe("7");
  });
  it("quotes commas, quotes and line breaks; empty for null", () => {
    expect(csvCell("advance, not counted")).toBe('"advance, not counted"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("=a,b")).toBe("\"'=a,b\"");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
});
