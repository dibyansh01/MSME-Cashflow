// ADR 0003 guard: "today" for overdue is the India date (todayIST) and the rule lives in
// lib/domain/receivables/aging.ts. Fails if the old server-time pattern comes back.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

const FORBIDDEN: [RegExp, string][] = [
  [/today\.setHours\(0,\s*0,\s*0,\s*0\)/, "server-local midnight as 'today' (use todayIST())"],
  [/new Date\([^)]*dueDate\)\s*[<>]/, "overdue by Date comparison (use isOverdue/daysOverdue)"],
  [/new Date\(\)\s*>\s*\w+\.dueDate/, "overdue by server time (use isOverdue/daysOverdue)"],
  [/\bdueDate\s*[<>]=?\s*\w*today\b/i, "overdue by Date comparison (use isOverdue/daysOverdue)"],
  [
    /new Date\(\)\.getTime\(\)\s*-\s*new Date\([^)]*(?:dueDate|DueDate)/,
    "days overdue from server time (use daysOverdue)",
  ],
];

describe("overdue rule guard (ADR 0003)", () => {
  const files = [...walk("app"), ...walk("lib"), ...walk("components")];

  it.each(FORBIDDEN)("no file uses %s", (pattern, why) => {
    const offenders = files.filter((f) => pattern.test(readFileSync(f, "utf8")));
    expect(offenders, why).toEqual([]);
  });
});
