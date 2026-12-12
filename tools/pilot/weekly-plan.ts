/**
 * PX-T1 pilot (throwaway, not part of the app): Tally/Busy outstanding exports → one-page
 * Weekly Cash Plan PDF. No database. See tools/pilot/README.md.
 *
 *   npm run pilot:plan -- --name "Sharma Traders" --bank 450000 \
 *     --receivables receivables.xlsx --payables payables.xlsx [--commitments fixed.csv] \
 *     [--as-of 2026-12-07] [--lag 15] [--slow-lag 30] [--credit-days 30] [--out tools/pilot/data/<firm>/plan.pdf]
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { d, isPositive, MoneyError } from "@/lib/money";
import { formatDateOnly, parseDateOnly, todayIST } from "@/lib/utils/date";
import { parseBills, type Bill, type BillKind, type Cell } from "@/lib/domain/imports/bills";
import { buildPilotPlan, type Commitment } from "./plan";
import { renderPlanPdf, rs } from "./pdf";
import { readRows } from "@/lib/imports/readRows";

const money = z.string().transform((s, ctx) => {
  try {
    return d(s);
  } catch (e) {
    if (!(e instanceof MoneyError)) throw e;
    ctx.addIssue({ code: "custom", message: `not an amount: "${s}"` });
    return z.NEVER;
  }
});
const dateArg = z.string().transform((s, ctx) => {
  const date = parseDateOnly(s);
  if (!date) {
    ctx.addIssue({ code: "custom", message: `not a date: "${s}" (use dd-mm-yyyy or yyyy-mm-dd)` });
    return z.NEVER;
  }
  return date;
});
const days = z.coerce.number().int().min(0).max(365);

const Args = z
  .object({
    name: z.string().min(1),
    bank: money,
    receivables: z.string().min(1),
    payables: z.string().min(1).optional(),
    commitments: z.string().min(1).optional(),
    "as-of": dateArg.optional(),
    lag: days.default(15),
    "slow-lag": days.default(30),
    "credit-days": days.default(30),
    out: z.string().optional(),
  })
  .refine((a) => a["slow-lag"] >= a.lag, {
    path: ["slow-lag"],
    message: "must be at least --lag",
  });

/** Commitments file: columns name, amount, day (day of month, 1–31). */
export function parseCommitments(rows: Cell[][]): Commitment[] {
  const text = (c: Cell) => (typeof c === "string" ? c.trim() : "");
  const [header, ...body] = rows;
  const idx = (n: string) => (header ?? []).findIndex((c) => text(c).toLowerCase() === n);
  const [ni, ai, di] = [idx("name"), idx("amount"), idx("day")];
  if (ni < 0 || ai < 0 || di < 0)
    throw new Error("Commitments file needs columns: name, amount, day");
  return body
    .filter((r) => text(r[ni] ?? null))
    .map((r, i) => {
      const day = Number(text(r[di] ?? null));
      if (!Number.isInteger(day) || day < 1 || day > 31) {
        throw new Error(`Commitments row ${i + 2}: day must be 1–31`);
      }
      let amount;
      try {
        amount = d(text(r[ai] ?? null));
      } catch (e) {
        if (!(e instanceof MoneyError)) throw e;
        throw new Error(`Commitments row ${i + 2}: amount is not a number`);
      }
      if (!isPositive(amount))
        throw new Error(`Commitments row ${i + 2}: amount must be above zero`);
      return { name: text(r[ni] ?? null), amount, dayOfMonth: day };
    });
}

async function loadBills(
  path: string,
  kind: BillKind,
  asOf: Date,
  creditDays: number
): Promise<Bill[]> {
  const result = parseBills(await readRows(path), { kind, asOf, defaultCreditDays: creditDays });
  if (!result.ok) throw new Error(`${path}: ${result.error}`);
  const total = result.bills.reduce((s, b) => s.plus(b.amount), d(0));
  process.stdout.write(`${kind}: ${result.bills.length} bills, ${rs(total)} (${path})\n`);
  for (const s of result.skipped) process.stdout.write(`  skipped row ${s.row}: ${s.reason}\n`);
  return result.bills;
}

async function main() {
  const { values } = parseArgs({
    options: Object.fromEntries(
      [
        "name",
        "bank",
        "receivables",
        "payables",
        "commitments",
        "as-of",
        "lag",
        "slow-lag",
        "credit-days",
        "out",
      ].map((k) => [k, { type: "string" as const }])
    ),
  });
  const parsed = Args.safeParse(values);
  if (!parsed.success) {
    process.stderr.write(
      `Invalid arguments:\n${parsed.error.issues.map((i) => `  --${i.path.join(".")}: ${i.message}`).join("\n")}\n` +
        "See tools/pilot/README.md.\n"
    );
    process.exit(2);
  }
  const a = parsed.data;
  const asOf = a["as-of"] ?? todayIST();

  const receivables = await loadBills(a.receivables, "receivable", asOf, a["credit-days"]);
  const payables = a.payables ? await loadBills(a.payables, "payable", asOf, a["credit-days"]) : [];
  const commitments = a.commitments ? parseCommitments(await readRows(a.commitments)) : [];

  const plan = buildPilotPlan({
    asOf,
    bankBalance: a.bank,
    receivables,
    payables,
    commitments,
    options: {
      lagDays: a.lag,
      conservativeLagDays: a["slow-lag"],
      defaultCreditDays: a["credit-days"],
    },
  });
  const out =
    a.out ??
    `weekly-plan-${a.name.replace(/[^\w]+/g, "-").toLowerCase()}-${asOf.toISOString().slice(0, 10)}.pdf`;
  await writeFile(out, renderPlanPdf(plan, a.name));
  const sf = plan.shortfall;
  process.stdout.write(
    `\nWrote ${out} (as of ${formatDateOnly(asOf)}). ` +
      (sf
        ? `Shortfall in week of ${formatDateOnly(sf.weekStart)}: ${rs(sf.amount)}.\n`
        : "No shortfall on expected timing.\n")
  );
}

// Run only when executed directly (tests import parseCommitments).
if (process.argv[1] && /weekly-plan\.ts$/.test(process.argv[1])) {
  main().catch((e: unknown) => {
    process.stderr.write(`Error: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}
