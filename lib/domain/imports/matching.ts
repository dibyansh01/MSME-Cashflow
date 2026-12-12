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

const LEGAL_TAIL = new Set(["pvt", "private", "ltd", "limited", "llp", "co", "company", "and"]);

export function matchName(name: string): string {
  const words = partyKey(name)
    .replace(/^m\s*\/\s*s\.?\s+/, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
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

function pairs(s: string): Map<string, number> {
  const m = new Map<string, number>();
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

/** Dice similarity of two strings (multiset of character pairs), 0–1. */
export function dice(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pa = pairs(a);
  const pb = pairs(b);
  let common = 0;
  for (const [p, n] of pa) common += Math.min(n, pb.get(p) ?? 0);
  return (2 * common) / (a.length - 1 + (b.length - 1));
}

/** Similarity of two match names, 0–1 (see the header). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  return 0.7 * dice(core(a), core(b)) + 0.3 * dice(a, b);
}

export type Party = { id: string; name: string };
export type Suggestion = { id: string; name: string; score: number; sameName: boolean };

/** Existing parties that may be the same as `name`, best first. Call it for names with no exact partyKey match. */
export function suggestParties(name: string, existing: readonly Party[]): Suggestion[] {
  const m = matchName(name);
  const out: Suggestion[] = [];
  for (const p of existing) {
    const pm = matchName(p.name);
    const score = similarity(m, pm);
    if (score >= SUGGEST_AT) out.push({ id: p.id, name: p.name, score: Math.round(score * 100) / 100, sameName: m === pm });
  }
  return out.sort((x, y) => y.score - x.score || x.name.localeCompare(y.name)).slice(0, MAX_SUGGESTIONS);
}
