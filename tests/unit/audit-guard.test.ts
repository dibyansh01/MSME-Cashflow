/**
 * Static guard (P1-T6): every write to a money table in app/ or lib/ goes through a
 * transaction client (`tx.`) and is matched by a writeAudit() call in the same file.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const MONEY_MODELS =
  "invoice|paymentEntry|receipt|receiptAllocation|adjustment|creditNote|vendorInvoice|vendorPayment|expense|bankBalanceSnapshot|commitment";
const WRITE =
  "create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany";
const anyWrite = new RegExp(`\\b(\\w+)\\.(${MONEY_MODELS})\\.(${WRITE})\\(`, "g");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const files = [...walk(path.join(ROOT, "app")), ...walk(path.join(ROOT, "lib"))].filter(
  (f) => !f.includes(`${path.sep}lib${path.sep}db${path.sep}`)
);

const writers = files
  .map((f) => ({ file: path.relative(ROOT, f), src: fs.readFileSync(f, "utf8") }))
  .map((x) => ({ ...x, writes: [...x.src.matchAll(anyWrite)] }))
  .filter((x) => x.writes.length > 0);

describe("money writes are audited", () => {
  it("finds the money-writing files", () => {
    expect(writers.map((w) => w.file).sort()).toEqual(
      [
        "app/expenses/actions.ts",
        "app/invoices/actions.ts",
        "lib/services/receiptService.ts",
        "lib/services/importService.ts",
        "lib/services/cashService.ts",
        "app/vendor-invoices/[id]/payment/actions.ts",
        "app/vendor-invoices/actions.ts",
      ].sort()
    );
  });

  it("only the receipt service updates an invoice's cached balance (ADR 0012)", () => {
    const updaters = files
      .filter((f) => /\.invoice\.(update|updateMany|upsert)\(/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(ROOT, f));
    expect(updaters).toEqual(["lib/services/receiptService.ts"]);
  });

  it.each(writers.map((w) => [w.file, w] as const))("%s writes only through tx", (_f, w) => {
    const clients = w.writes.map((m) => m[1]);
    expect(clients.every((c) => c === "tx")).toBe(true);
  });

  it.each(writers.map((w) => [w.file, w] as const))(
    "%s has one writeAudit per money write",
    (_f, w) => {
      const audits = (w.src.match(/await writeAudit\(tx,/g) ?? []).length;
      expect(audits).toBe(w.writes.length);
    }
  );
});
