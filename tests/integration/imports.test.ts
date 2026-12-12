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
  matchPartyAction,
  rollbackImportAction,
  startImport,
} from "@/app/imports/actions";
import { getBatch, namesToCheck } from "@/lib/services/importReads";
import { GET as errorFile } from "@/app/imports/[id]/errors/route";
import {
  commitImport,
  discardImport,
  matchParty,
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
const matchOrg = `it-imp-match-${randomUUID()}`;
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
  await q(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Imports'), ($2, 'Other'), ($3, 'Match')`, [
    org,
    otherOrg,
    matchOrg,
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
    "ImportMapping",
  ]) {
    await q(`DELETE FROM "${t}" WHERE "organizationId" IN ($1, $2, $3)`, [org, otherOrg, matchOrg]);
  }
  await q(`DELETE FROM "User" WHERE id = $1`, [me]);
  await q(`DELETE FROM "Organization" WHERE id IN ($1, $2, $3)`, [org, otherOrg, matchOrg]);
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
  it("empty, unsupported type; no header row opens the column picker", async () => {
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
    expect(r).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Couldn't find the column headings/),
      chooseColumns: { rows: [["a", "b"], ["1", "2"]], guess: null },
    });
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

describe("party matching (P3-T3)", () => {
  it("suggests close names, joins only what the person chooses, and commit uses the choice", async () => {
    // Existing customers of this company, spelled unlike the file; one of another company.
    await q(
      `INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $3, 'M/s Kaveri Builders Pvt. Ltd.'), ($2, $3, 'Raj Electrical')`,
      [`${matchOrg}-kaveri`, `${matchOrg}-raj`, matchOrg]
    );
    const db = getTenantClient(matchOrg);
    const p = await preview("receivables.csv", "CUSTOMER_OUTSTANDING", matchOrg);
    if (!p.ok) throw new Error(p.error);
    expect(p.newParties).toBe(5); // no name is joined on a guess

    const names = await namesToCheck(db, p.batchId);
    const byName = Object.fromEntries(names.map((n) => [n.name, n]));
    expect(byName["Kaveri Builders"].suggestions).toMatchObject([{ id: `${matchOrg}-kaveri`, sameName: true, score: 1 }]);
    expect(byName["Kaveri Builders"].bills).toBe(2);
    expect(byName["Kaveri Builders"].total).toBe("₹3,70,000.00");
    expect(byName["Raj Electricals"].suggestions[0]).toMatchObject({ id: `${matchOrg}-raj`, sameName: false });
    expect(byName["Gupta Hardware"].suggestions).toEqual([]);
    expect(names.slice(0, 2).map((n) => n.name).sort()).toEqual(["Kaveri Builders", "Raj Electricals"]);
    // Another company's customer is never offered.
    expect(names.flatMap((n) => n.suggestions).some((s) => s.id.startsWith(otherOrg))).toBe(false);

    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: me, role: "OWNER", organizationId: matchOrg },
    } as unknown as Session);
    const match = (partyKey: string, partyId: string) => {
      const f = new FormData();
      f.set("batchId", p.batchId);
      f.set("partyKey", partyKey);
      f.set("partyId", partyId);
      return matchPartyAction({}, f);
    };
    expect(await match("kaveri builders", `${matchOrg}-kaveri`)).toEqual({
      success: true,
      message: "Saved: these bills will go to M/s Kaveri Builders Pvt. Ltd.",
    });
    expect((await match("kaveri builders", `${otherOrg}-mehta`)).error).toMatch(/not found/);
    expect((await match("nobody", `${matchOrg}-kaveri`)).error).toMatch(/No bills/);
    // Choose, then change your mind: back to a new party.
    expect((await match("raj electricals", `${matchOrg}-raj`)).success).toBe(true);
    expect(await match("raj electricals", "")).toEqual({ success: true, message: "Saved: a new party will be created." });
    const rows = (await getBatch(db, p.batchId, "READY"))!.rows;
    expect(rows.filter((r) => r.party === "Kaveri Builders").map((r) => r.message)).toEqual([
      "same as M/s Kaveri Builders Pvt. Ltd. (your choice)",
      "same as M/s Kaveri Builders Pvt. Ltd. (your choice)",
    ]);
    expect(rows.find((r) => r.party === "Raj Electricals")!.message).toBe("new party");

    const c = await commitImport(matchOrg, me, p.batchId);
    expect(c).toMatchObject({ ok: true, created: 9, newParties: 4 });
    const kaveri = await q(`SELECT count(*)::int AS n FROM "Invoice" WHERE "customerId" = $1`, [`${matchOrg}-kaveri`]);
    expect(kaveri[0].n).toBe(2);
    const customers = await q(`SELECT name FROM "Customer" WHERE "organizationId" = $1`, [matchOrg]);
    expect(customers.map((r) => r.name).sort()).toEqual([
      "Gupta Hardware",
      "M/s Kaveri Builders Pvt. Ltd.",
      "Mehta Steel Works",
      "Om Sai Enterprises",
      "Raj Electrical",
      "Raj Electricals",
    ]);
    const [audit] = await q(
      `SELECT after FROM "AuditLog" WHERE "organizationId" = $1 AND "entityId" = $2`,
      [matchOrg, p.batchId]
    );
    expect(audit.after.matchedParties).toEqual([{ fileName: "Kaveri Builders", id: `${matchOrg}-kaveri` }]);
    // Once committed, nothing is left to check and choices can't change.
    expect(await namesToCheck(db, p.batchId)).toEqual([]);
    expect((await match("kaveri builders", "")).error).toMatch(/already committed/);

    // Undo keeps the matched existing customer and removes only what the import created.
    expect(await rollbackImport(matchOrg, me, p.batchId)).toMatchObject({ ok: true, deletedBills: 9, deletedParties: 4 });
    const left = await q(`SELECT id FROM "Customer" WHERE "organizationId" = $1 ORDER BY id`, [matchOrg]);
    expect(left.map((r) => r.id)).toEqual([`${matchOrg}-kaveri`, `${matchOrg}-raj`]);
  });

  it("a matched customer deleted before commit stops the commit; nothing is written", async () => {
    await q(`INSERT INTO "Customer" (id, "organizationId", name) VALUES ($1, $2, 'Om Sai Enterprise')`, [
      `${matchOrg}-om`,
      matchOrg,
    ]);
    const p = await preview("receivables.csv", "CUSTOMER_OUTSTANDING", matchOrg);
    if (!p.ok) throw new Error(p.error);
    expect(await matchParty(matchOrg, p.batchId, "om sai enterprises", `${matchOrg}-om`)).toMatchObject({ ok: true });
    await q(`DELETE FROM "Customer" WHERE id = $1`, [`${matchOrg}-om`]);
    expect(await commitImport(matchOrg, me, p.batchId)).toEqual({ ok: false, error: "PARTY_GONE" });
    expect((await getBatch(getTenantClient(matchOrg), p.batchId))!.batch.status).toBe("PREVIEWED");
    const bills = await q(`SELECT count(*)::int AS n FROM "Invoice" WHERE "organizationId" = $1`, [matchOrg]);
    expect(bills[0].n).toBe(0);
  });

  it("re-import under another spelling, matched: bills the party already has (same number) are skipped", async () => {
    const p1 = await preview("receivables.csv", "CUSTOMER_OUTSTANDING", matchOrg);
    if (!p1.ok) throw new Error(p1.error);
    expect(await matchParty(matchOrg, p1.batchId, "kaveri builders", `${matchOrg}-kaveri`)).toMatchObject({ ok: true });
    expect(await commitImport(matchOrg, me, p1.batchId)).toMatchObject({ ok: true, created: 9 });

    const text = new TextDecoder().decode(await file("receivables.csv")).replaceAll("Kaveri Builders", "Kaveri Builders & Co");
    const p2 = await preview("receivables.csv", "CUSTOMER_OUTSTANDING", matchOrg, new TextEncoder().encode(text));
    if (!p2.ok) throw new Error(p2.error);
    expect(p2.readyCount).toBe(2); // the other 7 are duplicates by bill key
    // Another company can't touch this batch.
    expect(await matchParty(otherOrg, p2.batchId, "kaveri builders & co", `${matchOrg}-kaveri`)).toEqual({
      ok: false,
      error: "NOT_FOUND",
    });
    expect(await matchParty(matchOrg, p2.batchId, "kaveri builders & co", `${matchOrg}-kaveri`)).toMatchObject({ ok: true });
    expect(await commitImport(matchOrg, me, p2.batchId)).toEqual({ ok: false, error: "NOTHING_TO_IMPORT" });
    const kaveri = await q(`SELECT count(*)::int AS n FROM "Invoice" WHERE "customerId" = $1`, [`${matchOrg}-kaveri`]);
    expect(kaveri[0].n).toBe(2);
    expect(await rollbackImport(matchOrg, me, p1.batchId)).toMatchObject({ ok: true });
  });
});

describe("choosing and remembering columns (P3-T1b)", () => {
  const odd = new TextEncoder().encode(
    "Sharma Traders\nKhata,Bill,Bakaya Rs,Mudat\nGupta Hardware,INV/1,\"1,85,000.00\",12-10-2026\nMehta Steel,INV/2,\"64,500.50\",19-11-2026\n"
  );
  const base = (organizationId: string) => ({
    orgId: organizationId,
    actorId: me,
    kind: "VENDOR_OUTSTANDING" as const,
    fileName: "odd.csv",
    bytes: odd,
    asOf,
    defaultCreditDays: 30,
  });
  const columns = { headerRow: 1, cols: { party: 0, ref: 1, amount: 2, dueDate: 3 } };

  it("asks for columns when headings aren't found; remembers the choice for the next file; only for this company", async () => {
    const db = getTenantClient(matchOrg);
    const first = await previewImport(db, base(matchOrg));
    expect(first).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't find the column headings/) });
    if (first.ok) throw new Error("unexpected");
    expect(first.chooseColumns!.rows[1]).toEqual(["Khata", "Bill", "Bakaya Rs", "Mudat"]);
    expect(first.chooseColumns!.guess).toBeNull();
    expect(await q(`SELECT count(*)::int AS n FROM "ImportBatch" WHERE "organizationId" = $1 AND kind = 'VENDOR_OUTSTANDING'`, [matchOrg])).toEqual([{ n: 0 }]);

    // A bad choice shows the picker again with the problem.
    const bad = await previewImport(db, { ...base(matchOrg), columns: { headerRow: 1, cols: { party: 0 } } });
    expect(bad).toMatchObject({ ok: false, error: "Choose the column with the amount.", chooseColumns: { guess: { headerRow: 1 } } });

    const chosen = await previewImport(db, { ...base(matchOrg), columns, rememberColumns: true });
    expect(chosen).toMatchObject({ ok: true, readyCount: 2, columnsFrom: "chosen" });
    const saved = await q(`SELECT kind, signature, columns FROM "ImportMapping" WHERE "organizationId" = $1`, [matchOrg]);
    expect(saved).toEqual([{ kind: "VENDOR_OUTSTANDING", signature: "khata|bill|bakaya rs|mudat", columns: columns.cols }]);

    // The next upload of this layout needs no choosing.
    const again = await previewImport(db, base(matchOrg));
    expect(again).toMatchObject({ ok: true, readyCount: 2, columnsFrom: "saved" });
    // Asking to choose starts from the saved columns; choosing again updates (never duplicates) them.
    const ask = await previewImport(db, { ...base(matchOrg), chooseColumns: true });
    expect(ask).toMatchObject({ ok: false, chooseColumns: { guess: columns } });
    const changed = { headerRow: 1, cols: { party: 0, amount: 2 } };
    expect(await previewImport(db, { ...base(matchOrg), columns: changed, rememberColumns: true })).toMatchObject({ ok: true });
    expect(await q(`SELECT columns FROM "ImportMapping" WHERE "organizationId" = $1`, [matchOrg])).toEqual([{ columns: changed.cols }]);
    // Customers' files are a different kind: the vendor layout isn't applied to them.
    expect(await previewImport(db, { ...base(matchOrg), kind: "CUSTOMER_OUTSTANDING" })).toMatchObject({ ok: false });
    // Another company never gets this company's layout.
    expect(await previewImport(getTenantClient(otherOrg), base(otherOrg))).toMatchObject({ ok: false, chooseColumns: { guess: null } });
  });

  it("the upload form's column fields reach the preview", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: me, role: "OWNER", organizationId: otherOrg },
    } as unknown as Session);
    const f = new FormData();
    for (const [k, v] of Object.entries({ kind: "VENDOR_OUTSTANDING", asOf: "2026-12-07", creditDays: "30", col_headerRow: "1", col_party: "0", col_amount: "2", col_ref: "1", col_dueDate: "3", col_billDate: "", col_overdue: "" }))
      f.set(k, v);
    f.set("file", new Blob([odd]), "odd.csv");
    const asked = new FormData();
    for (const [k, v] of f.entries()) if (!k.startsWith("col_")) asked.set(k, v);
    const prompt = await startImport({}, asked);
    expect(prompt.columns?.rows[1]).toEqual(["Khata", "Bill", "Bakaya Rs", "Mudat"]);
    const done = await startImport({}, f).catch((e: { url?: string }) => e.url);
    expect(done).toMatch(/^\/imports\//);
    // "Remember" was not ticked: nothing saved for this company.
    expect(await q(`SELECT count(*)::int AS n FROM "ImportMapping" WHERE "organizationId" = $1`, [otherOrg])).toEqual([{ n: 0 }]);
    // Whitespace is "not chosen", never column 0.
    f.set("col_amount", "  ");
    expect((await startImport({}, f)).columns).toBeDefined();
    f.set("col_amount", "abc");
    expect((await startImport({}, f)).error).toBe("Choose the columns again.");
  });

  it("remembering twice at once saves one layout; a data row picked as headings is not remembered", async () => {
    const third = `it-imp-third-${randomUUID()}`;
    await q(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Third')`, [third]);
    try {
      const db = getTenantClient(third);
      const results = await Promise.all([
        previewImport(db, { ...base(third), columns, rememberColumns: true }),
        previewImport(db, { ...base(third), columns, rememberColumns: true }),
      ]);
      expect(results.every((r) => r.ok)).toBe(true);
      expect(await q(`SELECT count(*)::int AS n FROM "ImportMapping" WHERE "organizationId" = $1`, [third])).toEqual([{ n: 1 }]);

      // Row 3 (a bill) chosen as the "heading row": the preview works, nothing new is remembered.
      const dataRow = { headerRow: 2, cols: { party: 0, amount: 2 } };
      expect(await previewImport(db, { ...base(third), columns: dataRow, rememberColumns: true })).toMatchObject({ ok: true });
      const saved = await q(`SELECT signature FROM "ImportMapping" WHERE "organizationId" = $1`, [third]);
      expect(saved).toEqual([{ signature: "khata|bill|bakaya rs|mudat" }]);
    } finally {
      for (const t of ["ImportRow", "ImportBatch", "ImportMapping"])
        await q(`DELETE FROM "${t}" WHERE "organizationId" = $1`, [third]);
      await q(`DELETE FROM "Organization" WHERE id = $1`, [third]);
    }
  });
});
