/**
 * P3-T1a: import preview → commit → rollback against a real database, as `cashflow_app` (RLS on),
 * with the pilot's Tally fixtures.
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getServerSession, type Session } from "next-auth";
import {
  commitImportAction,
  discardImportAction,
  rollbackImportAction,
  startImport,
} from "@/app/imports/actions";
import { getBatch } from "@/lib/services/importReads";
import { GET as errorFile } from "@/app/imports/[id]/errors/route";
import {
  commitImport,
  discardImport,
  previewImport,
  rollbackImport,
} from "@/lib/services/importService";
import { getTenantClient } from "@/lib/db/tenant";
import { parseDateOnly } from "@/lib/utils/date";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

const OWNER_URL = process.env.INTEGRATION_OWNER_URL!;
const org = `it-imp-${randomUUID()}`;
const otherOrg = `it-imp-other-${randomUUID()}`;
const me = `it-imp-user-${randomUUID()}`;
let owner: Client;
const FIXTURES = path.resolve(__dirname, "../../tools/pilot/fixtures");
const asOf = parseDateOnly("2026-12-07")!;

const file = async (name: string) => new Uint8Array(await readFile(path.join(FIXTURES, name)));
const preview = async (
  name: string,
  kind: "CUSTOMER_OUTSTANDING" | "VENDOR_OUTSTANDING",
  organizationId = org,
  bytes?: Uint8Array
) =>
  previewImport(getTenantClient(organizationId), {
    orgId: organizationId,
    actorId: me,
    kind,
    fileName: name,
    bytes: bytes ?? (await file(name)),
    asOf,
    defaultCreditDays: 30,
  });
const q = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;

beforeAll(async () => {
  owner = new Client({ connectionString: OWNER_URL });
  await owner.connect();
  await q(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Imports'), ($2, 'Other')`, [
    org,
    otherOrg,
  ]);
  await q(`INSERT INTO "User" (id, name, email, password) VALUES ($1, 'Importer', $2, 'x')`, [
    me,
    `${me}@example.test`,
  ]);
  // An existing customer, spelled differently: the import must attach its bills to it.
  await q(
    `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'gupta  hardware')`,
    [`${org}-gupta`, org]
  );
  // Same name in another company: must not be matched.
  await q(
    `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Mehta Steel Works')`,
    [`${otherOrg}-mehta`, otherOrg]
  );
});
afterAll(async () => {
  if (!owner) return;
  for (const t of [
    "AuditLog",
    "FollowUp",
    "VendorInvoice",
    "Vendor",
    "Invoice",
    "Customer",
    "ImportRow",
    "ImportBatch",
  ]) {
    await q(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2)`, [org, otherOrg]);
  }
  await q(`DELETE FROM "User" WHERE id = $1`, [me]);
  await q(`DELETE FROM "Organization" WHERE id IN ($1, $2)`, [org, otherOrg]);
  await owner.end();
});

describe("customer outstanding import", () => {
  let batchId = "";

  it("preview stages every row and changes nothing else", async () => {
    const r = await preview("receivables.csv", "CUSTOMER_OUTSTANDING");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    batchId = r.batchId;
    // 9 bills; the ₹25,000 advance is skipped. File grand total 12,36,550.50 = 12,61,550.50 − 25,000.
    expect([r.readyCount, r.readyTotal.toFixed(2), r.newParties]).toEqual([9, "1261550.50", 4]);
    const rows = await q(
      `SELECT status, count(*)::int n FROM "ImportRow" WHERE "batchId" = $1 GROUP BY status ORDER BY status`,
      [batchId]
    );
    expect(rows).toEqual([
      { status: "READY", n: 9 },
      { status: "SKIPPED", n: 1 },
    ]);
    expect(
      (await q(`SELECT count(*)::int n FROM "Invoice" WHERE "organizationId" = $1`, [org]))[0].n
    ).toBe(0);
  });

  it("commit creates the bills and new customers in one go, audited; only once", async () => {
    const r = await commitImport(org, me, batchId);
    expect(r).toMatchObject({ ok: true, created: 9, newParties: 4 });
    if (r.ok) expect(r.total.toFixed(2)).toBe("1261550.50");
    const [sum] = await q(
      `SELECT count(*)::int n, sum("outstandingAmount")::text total, count(DISTINCT "externalRef")::int refs FROM "Invoice" WHERE "importBatchId" = $1`,
      [batchId]
    );
    expect(sum).toEqual({ n: 9, total: "1261550.50", refs: 9 });
    const gupta = await q(
      `SELECT "invoiceNo" FROM "Invoice" WHERE "customerId" = $1 ORDER BY "invoiceNo"`,
      [`${org}-gupta`]
    );
    expect(gupta.map((g) => g.invoiceNo)).toEqual(["INV/0412", "INV/0488"]);
    expect(
      (await q(`SELECT count(*)::int n FROM "Customer" WHERE "importBatchId" = $1`, [batchId]))[0].n
    ).toBe(4);
    const audit = await q(
      `SELECT action, after->>'status' s, after->>'bills' b FROM "AuditLog" WHERE "entityId" = $1`,
      [batchId]
    );
    expect(audit).toEqual([{ action: "UPDATE", s: "COMMITTED", b: "9" }]);
    expect(await commitImport(org, me, batchId)).toEqual({ ok: false, error: "NOT_PREVIEWED" });
  });

  it("re-uploading the same file adds nothing (every bill is a duplicate)", async () => {
    const r = await preview("receivables.csv", "CUSTOMER_OUTSTANDING");
    expect(r).toMatchObject({ ok: true, readyCount: 0 });
    if (!r.ok) return;
    expect(await commitImport(org, me, r.batchId)).toEqual({
      ok: false,
      error: "NOTHING_TO_IMPORT",
    });
    // The failed commit rolled back its claim: still a preview, which can be discarded.
    expect(await discardImport(org, r.batchId)).toBe(true);
  });

  it("another company can't commit or roll back this batch", async () => {
    expect(await rollbackImport(otherOrg, me, batchId)).toEqual({ ok: false, error: "NOT_FOUND" });
  });

  it("rollback is refused while something was recorded against a bill, then removes everything", async () => {
    const [inv] = await q(`SELECT id FROM "Invoice" WHERE "importBatchId" = $1 LIMIT 1`, [batchId]);
    await q(
      `INSERT INTO "FollowUp" (id, "organizationId", "invoiceId", method, status) VALUES ($1, $2, $3, 'CALL', 'NO_RESPONSE')`,
      [`${org}-fu`, org, inv.id]
    );
    expect(await rollbackImport(org, me, batchId)).toEqual({
      ok: false,
      error: "IN_USE",
      detail: "1 follow-up",
    });
    expect((await q(`SELECT status FROM "ImportBatch" WHERE id = $1`, [batchId]))[0].status).toBe(
      "COMMITTED"
    );

    await q(`DELETE FROM "FollowUp" WHERE id = $1`, [`${org}-fu`]);
    expect(await rollbackImport(org, me, batchId)).toEqual({
      ok: true,
      deletedBills: 9,
      deletedParties: 4,
    });
    expect(
      (await q(`SELECT count(*)::int n FROM "Invoice" WHERE "organizationId" = $1`, [org]))[0].n
    ).toBe(0);
    // The customer that existed before the import stays; only the 4 it created are gone.
    expect(
      (await q(`SELECT id FROM "Customer" WHERE "organizationId" = $1`, [org])).map((c) => c.id)
    ).toEqual([`${org}-gupta`]);
    expect(await rollbackImport(org, me, batchId)).toEqual({ ok: false, error: "NOT_COMMITTED" });
    const audits = await q(
      `SELECT after->>'status' s FROM "AuditLog" WHERE "entityId" = $1 ORDER BY "at"`,
      [batchId]
    );
    expect(audits.map((a) => a.s)).toEqual(["COMMITTED", "ROLLED_BACK"]);

    // No residue: the same file is ready to import again.
    const again = await preview("receivables.csv", "CUSTOMER_OUTSTANDING");
    expect(again).toMatchObject({ ok: true, readyCount: 9 });
    if (again.ok) await discardImport(org, again.batchId);
  });

  it("two commits of the same preview at once: exactly one succeeds", async () => {
    const r = await preview("receivables.csv", "CUSTOMER_OUTSTANDING");
    if (!r.ok) throw new Error(r.error);
    const results = await Promise.all([
      commitImport(org, me, r.batchId),
      commitImport(org, me, r.batchId),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(
      (await q(`SELECT count(*)::int n FROM "Invoice" WHERE "importBatchId" = $1`, [r.batchId]))[0]
        .n
    ).toBe(9);
    expect(await rollbackImport(org, me, r.batchId)).toMatchObject({ ok: true, deletedBills: 9 });
  });
});

describe("vendor outstanding import", () => {
  it("creates vendor bills and vendors; rolls back cleanly", async () => {
    const r = await preview("payables.csv", "VENDOR_OUTSTANDING");
    expect(r).toMatchObject({ ok: true, readyCount: 5, newParties: 4 });
    if (!r.ok) return;
    expect(r.readyTotal.toFixed(2)).toBe("918000.00"); // = file grand total
    expect(await commitImport(org, me, r.batchId)).toMatchObject({ ok: true, created: 5 });
    const [v] = await q(
      `SELECT count(*)::int n, sum("outstandingAmount")::text t FROM "VendorInvoice" WHERE "importBatchId" = $1`,
      [r.batchId]
    );
    expect(v).toEqual({ n: 5, t: "918000.00" });
    expect(await rollbackImport(org, me, r.batchId)).toEqual({
      ok: true,
      deletedBills: 5,
      deletedParties: 4,
    });
  });
});

describe("files without bill numbers, other encodings", () => {
  it("identical bills without a number are both imported; re-upload adds nothing; Windows-1252 names read", async () => {
    // "Café Traders" saved by Excel as Windows-1252 (é = 0xE9), two identical ₹10,000 bills, no numbers.
    const csv =
      'Date,Party\'s Name,Pending Amount,Due on\n01-11-2026,Caf\u00e9 Traders,"10,000.00 Dr",01-12-2026\n01-11-2026,Caf\u00e9 Traders,"10,000.00 Dr",01-12-2026\n';
    const bytes = Uint8Array.from([...csv].map((c) => c.charCodeAt(0)));
    const r = await preview("nonumbers.csv", "CUSTOMER_OUTSTANDING", org, bytes);
    expect(r).toMatchObject({ ok: true, readyCount: 2 });
    if (!r.ok) return;
    const c = await commitImport(org, me, r.batchId);
    expect(c).toMatchObject({ ok: true, created: 2, newParties: 1 });
    expect(
      (await q(`SELECT name FROM "Customer" WHERE "importBatchId" = $1`, [r.batchId]))[0].name
    ).toBe("Café Traders");
    const [audit] = await q(
      `SELECT after->'newParties'->0->>'name' n FROM "AuditLog" WHERE "entityId" = $1`,
      [r.batchId]
    );
    expect(audit.n).toBe("Café Traders");
    const again = await preview("nonumbers.csv", "CUSTOMER_OUTSTANDING", org, bytes);
    expect(again).toMatchObject({ ok: true, readyCount: 0 });
    if (again.ok) await discardImport(org, again.batchId);
    expect(await rollbackImport(org, me, r.batchId)).toEqual({
      ok: true,
      deletedBills: 2,
      deletedParties: 1,
    });
  });
});

describe("bad files", () => {
  it("empty, unsupported type, no header row", async () => {
    expect(await preview("x.csv", "CUSTOMER_OUTSTANDING", org, new Uint8Array())).toEqual({
      ok: false,
      error: "The file is empty.",
    });
    expect(
      await preview("x.xls", "CUSTOMER_OUTSTANDING", org, new Uint8Array([1, 2]))
    ).toMatchObject({ ok: false, error: expect.stringMatching(/Unsupported file type/) });
    const r = await preview(
      "x.csv",
      "CUSTOMER_OUTSTANDING",
      org,
      new TextEncoder().encode("a,b\n1,2\n")
    );
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/header row/) });
  });
});

describe("import screens' actions (P3-T4)", () => {
  const signedInAs = (role: string) =>
    vi
      .mocked(getServerSession)
      .mockResolvedValue({ user: { id: me, role, organizationId: org } } as unknown as Session);
  const form = (fields: Record<string, string | Blob>, fileName?: string) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (v instanceof Blob) f.set(k, v, fileName);
      else f.set(k, v);
    }
    return f;
  };

  it("only Owner and Accounts may import", async () => {
    for (const role of ["SALES", "COLLECTOR", "VIEWER"]) {
      signedInAs(role);
      expect((await startImport({}, form({ kind: "CUSTOMER_OUTSTANDING" }))).error).toMatch(
        /role doesn/
      );
      expect((await commitImportAction({}, form({ batchId: "x" }))).error).toMatch(/role doesn/);
      expect(
        (await errorFile(new Request("http://x"), { params: Promise.resolve({ id: "x" }) })).status
      ).toBe(403);
    }
  });

  it("upload → preview page; commit; undo needs the confirm box; error file lists the skipped line", async () => {
    signedInAs("ACCOUNTS");
    const bytes = await file("receivables.csv");
    expect(
      await startImport(
        {},
        form(
          {
            kind: "CUSTOMER_OUTSTANDING",
            asOf: "2099-01-01",
            creditDays: "30",
            file: new Blob([bytes]),
          },
          "r.csv"
        )
      )
    ).toEqual({ error: "The report date can’t be in the future." });
    const redirected = await startImport(
      {},
      form(
        {
          kind: "CUSTOMER_OUTSTANDING",
          asOf: "2026-12-07",
          creditDays: "30",
          file: new Blob([bytes]),
        },
        "receivables.csv"
      )
    ).catch((e: { url?: string }) => e.url);
    expect(redirected).toMatch(/^\/imports\//);
    const batchId = String(redirected).split("/").pop()!;

    const csvRes = await errorFile(new Request("http://x"), {
      params: Promise.resolve({ id: batchId }),
    });
    expect(csvRes.status).toBe(200);
    const csv = await csvRes.text();
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(2); // header + the advance line
    expect(csv).toMatch(/SKIPPED/);

    // Another company can't see this batch or its error file.
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: me, role: "OWNER", organizationId: otherOrg },
    } as unknown as Session);
    expect(
      (await errorFile(new Request("http://x"), { params: Promise.resolve({ id: batchId }) })).status
    ).toBe(404);
    expect(await getBatch(getTenantClient(otherOrg), batchId)).toBeNull();
    expect((await commitImportAction({}, form({ batchId }))).error).toBe("Import not found.");
    signedInAs("ACCOUNTS");

    expect(await commitImportAction({}, form({ batchId }))).toEqual({
      success: true,
      message: "Imported 9 bills (₹12,61,550.50), 4 new parties.",
    });
    expect((await getBatch(getTenantClient(org), batchId))?.batch.status).toBe("COMMITTED");
    expect((await commitImportAction({}, form({ batchId }))).error).toBe(
      "This import was already committed or discarded."
    );
    expect((await discardImportAction({}, form({ batchId }))).error).toMatch(/already committed/);
    expect((await rollbackImportAction({}, form({ batchId }))).error).toMatch(/Tick the box/);
    expect(await rollbackImportAction({}, form({ batchId, confirm: "on" }))).toEqual({
      success: true,
      message: "Undone: 9 bills and 4 new parties removed.",
    });
    expect((await getBatch(getTenantClient(org), batchId))?.batch.status).toBe("ROLLED_BACK");
  });

  it("wrong file type is refused; a preview can be discarded", async () => {
    signedInAs("OWNER");
    const bytes = await file("receivables.csv");
    const fields = { kind: "CUSTOMER_OUTSTANDING", asOf: "2026-12-07", creditDays: "30" };
    expect(
      (await startImport({}, form({ ...fields, file: new Blob([bytes]) }, "receivables.xls"))).error
    ).toMatch(/\.xlsx or \.csv/);
    expect(
      (await startImport({}, form({ ...fields, creditDays: "abc", file: new Blob([bytes]) }, "r.csv")))
        .error
    ).toBe("Credit days must be a number");
    const batchId = String(
      await startImport({}, form({ ...fields, file: new Blob([bytes]) }, "r.csv")).catch(
        (e: { url?: string }) => e.url
      )
    )
      .split("/")
      .pop()!;
    expect(await discardImportAction({}, form({ batchId }))).toEqual({
      success: true,
      message: "Preview discarded. Nothing was imported.",
    });
    expect((await getBatch(getTenantClient(org), batchId))?.batch.status).toBe("DISCARDED");
    expect((await commitImportAction({}, form({ batchId }))).error).toMatch(/already committed or discarded/);
  });
});
