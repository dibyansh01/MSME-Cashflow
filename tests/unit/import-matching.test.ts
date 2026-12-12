import { describe, expect, it } from "vitest";
import { dice, matchName, partySuggester, similarity, suggestParties, SUGGEST_AT } from "@/lib/domain/imports/matching";

const score = (a: string, b: string) => similarity(matchName(a), matchName(b));

describe("matchName", () => {
  it("drops M/s, legal endings and punctuation; & is and; shree/shri/sri agree", () => {
    expect(matchName("M/s Mehta Steels Pvt. Ltd.")).toBe("mehta steels");
    expect(matchName("M/S. Kaveri Builders Private Limited")).toBe("kaveri builders");
    expect(matchName("Patel & Sons")).toBe("patel and sons");
    expect(matchName("Shree Balaji")).toBe(matchName("Sri Balaji"));
    expect(matchName("Bharat Engg Works")).toBe("bharat engineering works");
    expect(matchName("Sharma Trading Co.")).toBe("sharma trading");
  });
  it("legal words only at the end, and never the whole name", () => {
    expect(matchName("ABC Co-operative Bank Ltd")).toBe("abc co operative bank");
    expect(matchName("Limited")).toBe("limited");
    expect(matchName("  ")).toBe("");
  });
});

describe("similarity", () => {
  it("is 1 for the same match name, symmetric, 0 for very short names", () => {
    expect(score("M/s Mehta Steels Pvt. Ltd.", "mehta steels")).toBe(1);
    expect(score("Gupta Hardware", "Gupta Hardwares")).toBeCloseTo(score("Gupta Hardwares", "Gupta Hardware"));
    expect(dice("a", "b")).toBe(0);
  });
  it("suggests real variants (worked examples in the header)", () => {
    expect(score("Gupta Hardwares", "Gupta Hardware")).toBeCloseTo(0.96, 2);
    expect(score("Om Traders", "Om Trading")).toBeCloseTo(0.9, 2);
    for (const [a, b] of [
      ["Sharma Traders", "Sharma Trading Co"],
      ["Shree Balaji Steels", "Shri Balaji Steel"],
      ["Kumar Agencies", "Kumar Agency"],
    ])
      expect(score(a, b)).toBeGreaterThanOrEqual(SUGGEST_AT);
  });
  it("does not suggest different firms that share a trade word or a surname-only part", () => {
    for (const [a, b] of [
      ["Sai Enterprises", "Shiv Enterprises"],
      ["Om Traders", "Jai Traders"],
      ["A1 Enterprises", "A2 Enterprises"],
      ["Gupta Electricals", "Gupta Hardware"],
    ])
      expect(score(a, b)).toBeLessThan(SUGGEST_AT);
  });
});

describe("suggestParties", () => {
  const existing = [
    { id: "1", name: "Gupta Hardware" },
    { id: "2", name: "Gupta Hardwares & Paints" },
    { id: "3", name: "M/s Gupta Hardware Pvt Ltd" },
    { id: "4", name: "Mehta Steels" },
    { id: "5", name: "Gupta Hardwar" },
  ];
  it("best first, same-name flagged, at most 3, nothing below the threshold", () => {
    const s = suggestParties("Gupta Hardware.", existing);
    expect(s.map((x) => x.id)).toEqual(["1", "3", "5"]);
    expect(s[0]).toMatchObject({ score: 1, sameName: true });
    expect(s[2].sameName).toBe(false);
    expect(suggestParties("Kaveri Builders", existing)).toEqual([]);
    expect(suggestParties("Anything", [])).toEqual([]);
  });
});

describe("edge cases (review)", () => {
  it("keeps Devanagari words whole and matches their variants", () => {
    expect(matchName("मेहता स्टील्स")).toBe("मेहता स्टील्स");
    expect(score("मेहता स्टील्स प्रा. लि.", "मेहता स्टील्स")).toBeGreaterThanOrEqual(SUGGEST_AT);
    expect(score("मेहता स्टील्स", "शर्मा स्टील्स")).toBeLessThan(SUGGEST_AT);
  });
  it("finds names whose distinctive part is one letter", () => {
    expect(suggestParties("A Traders", [{ id: "1", name: "A Trading Co" }])).toMatchObject([{ id: "1" }]);
  });
  it("names of only punctuation match nothing", () => {
    expect(matchName("...")).toBe("");
    expect(similarity(matchName("..."), matchName("-"))).toBe(0);
    expect(suggestParties("...", [{ id: "1", name: "-" }])).toEqual([]);
  });
  it("500 new names against 3,000 parties in about a second at most (indexed)", () => {
    const words = ["gupta", "mehta", "sharma", "kaveri", "balaji", "patel", "raj", "om", "sai", "shiv", "kumar", "bharat"];
    const trades = ["hardware", "steels", "traders", "builders", "electricals", "agencies", "textiles", "plastics"];
    const name = (i: number) => `${words[i % 12]} ${words[(i * 7) % 12]}${i} ${trades[i % 8]}`;
    const parties = Array.from({ length: 3000 }, (_, i) => ({ id: String(i), name: name(i) }));
    const suggest = partySuggester(parties);
    const t = performance.now();
    for (let i = 0; i < 500; i++) suggest(`M/s ${name(i * 5)}s Pvt Ltd`);
    expect(performance.now() - t).toBeLessThan(1500);
    expect(suggest("M/s " + name(10) + " Pvt Ltd")[0]).toMatchObject({ id: "10", sameName: true });
  });
});
