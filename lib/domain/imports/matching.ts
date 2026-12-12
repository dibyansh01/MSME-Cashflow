/**
 * Party matching for imports (P3-T3). Pure.
 *
 * An imported name joins an existing party automatically only when partyKey() is equal
 * (case, spaces, trailing dots). Anything looser is a *suggestion* the person confirms:
 * we never merge on a fuzzy match, because joining two different firms puts one firm's
 * bills on the other's account.
 *
 *   matchName(name) = partyKey, then: "M/s" prefix dropped; "&" → "and"; punctuation → space;
 *                     shree/shri/sri/sree → "shri"; trailing legal words dropped
 *                     (pvt, private, ltd, limited, llp, co, company, and co).
 *   core(name)      = match name without generic trade words (traders, enterprises, industries,
 *                     agencies, works, sons…), or the whole match name if nothing else is left.
 *   score(a, b)     = 1 when the match names are equal ("same apart from M/s, Pvt Ltd, punctuation"),
 *                     else 0.7 × dice(core a, core b) + 0.3 × dice(match a, match b), where dice is
 *                     the Dice similarity of character pairs (0–1). The core carries most weight so
 *                     "Sai Enterprises" and "Shiv Enterprises" are not offered as the same firm.
 *   suggestions     = existing parties with score ≥ SUGGEST_AT, best first, at most MAX_SUGGESTIONS.
 *
 * Worked example: "M/s Mehta Steels Pvt. Ltd." vs existing "Mehta Steels" → both "mehta steels" →
 * score 1. "Gupta Hardwares" vs "Gupta Hardware" → 0.96. "Om Traders" vs "Om Trading" → 0.90.
 * "Gupta Electricals" vs "Gupta Hardware" → 0.34 and "Sai Enterprises" vs "Shiv Enterprises" → 0.23:
 * not suggested.
 */
import { partyKey } from "./plan";

export const SUGGEST_AT = 0.75;
export const MAX_SUGGESTIONS = 3;

const GENERIC = new Set([
  "trader", "traders", "trading", "enterprise", "enterprises", "industry", "industries", "agency",
  "agencies", "works", "and", "sons", "son", "brothers", "bros", "corporation", "corp", "company", "co",
  "store", "stores", "distributors", "suppliers", "udyog", "india",
]);
const ABBREVIATIONS: Record<string, string> = { engg: "engineering", eng: "engineering", bros: "brothers", intl: "international", mfg: "manufacturing" };

// Also the Hindi "प्रा. लि." / "प्राइवेट लिमिटेड".
const LEGAL_TAIL = new Set(["pvt", "private", "ltd", "limited", "llp", "co", "company", "and", "प्रा", "लि", "प्राइवेट", "लिमिटेड"]);

export function matchName(name: string): string {
  const words = partyKey(name)
    .replace(/^m\s*\/\s*s\.?\s+/, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ") // \p{M}: Devanagari vowel signs and virama are marks
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => (w === "shree" || w === "sri" || w === "sree" ? "shri" : (ABBREVIATIONS[w] ?? w)));
  // Drop legal words from the end only ("Co-operative Bank" keeps "co" when it isn't last), but
  // never the whole name ("Limited" alone stays "limited").
  let end = words.length;
  while (end > 1 && LEGAL_TAIL.has(words[end - 1])) end--;
  return words.slice(0, end).join(" ");
}

type Pairs = Map<string, number>;

function pairs(s: string): Pairs {
  const m: Pairs = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const p = s.slice(i, i + 2);
    m.set(p, (m.get(p) ?? 0) + 1);
  }
  return m;
}

function core(m: string): string {
  const kept = m.split(" ").filter((w) => !GENERIC.has(w));
  return kept.length ? kept.join(" ") : m;
}

/** A match name ready for scoring: computed once per name, not once per comparison. */
type Prepared = { m: string; c: string; mp: Pairs; cp: Pairs };

function prepare(name: string): Prepared {
  const m = matchName(name);
  const c = core(m);
  return { m, c, mp: pairs(m), cp: pairs(c) };
}

function diceOf(a: string, pa: Pairs, b: string, pb: Pairs): number {
  if (a === b) return a.length ? 1 : 0;
  if (a.length < 2 || b.length < 2) return 0;
  let common = 0;
  for (const [p, n] of pa) common += Math.min(n, pb.get(p) ?? 0);
  return (2 * common) / (a.length - 1 + (b.length - 1));
}

/** Highest Dice possible for two strings of these lengths (all pairs of the shorter shared). */
const diceBound = (a: string, b: string) =>
  a.length < 2 || b.length < 2 ? (a === b && a.length ? 1 : 0) : (2 * Math.min(a.length - 1, b.length - 1)) / (a.length - 1 + (b.length - 1));

function score(a: Prepared, b: Prepared): number {
  if (!a.m || !b.m) return 0; // a name of only punctuation matches nothing
  if (a.m === b.m) return 1;
  return 0.7 * diceOf(a.c, a.cp, b.c, b.cp) + 0.3 * diceOf(a.m, a.mp, b.m, b.mp);
}

/** Dice similarity of two strings (multiset of character pairs), 0–1. */
export function dice(a: string, b: string): number {
  return diceOf(a, pairs(a), b, pairs(b));
}

/** Similarity of two match names, 0–1 (see the header). Empty names match nothing. */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 0.7 * dice(core(a), core(b)) + 0.3 * dice(a, b);
}

export type Party = { id: string; name: string };
export type Suggestion = { id: string; name: string; score: number; sameName: boolean };

/**
 * Prepares the existing parties once; the returned function suggests for one new name.
 * Parties whose length makes SUGGEST_AT impossible are skipped before any pair counting.
 */
export function partySuggester(existing: readonly Party[]): (name: string) => Suggestion[] {
  const prepared = existing.map((p) => ({ p, x: prepare(p.name) }));
  // Index of core pairs → (party, count): a name is scored only against parties sharing a pair.
  const index = new Map<string, { i: number; n: number }[]>();
  prepared.forEach(({ x }, i) => {
    for (const [pair, n] of x.cp) {
      const list = index.get(pair);
      if (list) list.push({ i, n });
      else index.set(pair, [{ i, n }]);
    }
  });
  // Same match name, or same core (a one-letter core has no pairs to index).
  const byExact = new Map<string, number[]>();
  const put = (k: string, i: number) => byExact.set(k, [...(byExact.get(k) ?? []), i]);
  prepared.forEach(({ x }, i) => {
    put(`m:${x.m}`, i);
    put(`c:${x.c}`, i);
  });
  const common = new Int32Array(prepared.length);

  return (name) => {
    const a = prepare(name);
    if (!a.m) return [];
    const candidates = new Set<number>([...(byExact.get(`m:${a.m}`) ?? []), ...(byExact.get(`c:${a.c}`) ?? [])]);
    const touched: number[] = [];
    for (const [pair, n] of a.cp) {
      for (const e of index.get(pair) ?? []) {
        if (common[e.i] === 0) touched.push(e.i);
        common[e.i] += Math.min(n, e.n);
      }
    }
    for (const i of touched) {
      const x = prepared[i].x;
      // Exact core Dice from the index; the full-name part can add at most 0.3 × its bound.
      const coreDice = (2 * common[i]) / (a.c.length - 1 + (x.c.length - 1));
      if (0.7 * coreDice + 0.3 * diceBound(a.m, x.m) >= SUGGEST_AT) candidates.add(i);
      common[i] = 0;
    }
    const out: Suggestion[] = [];
    for (const i of candidates) {
      const { p, x } = prepared[i];
      const sc = score(a, x);
      if (sc >= SUGGEST_AT) out.push({ id: p.id, name: p.name, score: Math.round(sc * 100) / 100, sameName: a.m === x.m });
    }
    return out.sort((x, y) => y.score - x.score || x.name.localeCompare(y.name)).slice(0, MAX_SUGGESTIONS);
  };
}

/** Existing parties that may be the same as `name`, best first. For many names, use partySuggester. */
export function suggestParties(name: string, existing: readonly Party[]): Suggestion[] {
  return partySuggester(existing)(name);
}
