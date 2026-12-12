/**
 * Import pipeline (P3-T1a, ADR 0005): preview → commit → rollback, one batch per uploaded file.
 * Outstanding-bill files only for now (CUSTOMER_OUTSTANDING, VENDOR_OUTSTANDING).
 *
 *   preview  parses the file, plans every row (lib/domain/imports/plan.ts) and stages it. Nothing
 *            else changes.
 *   commit   creates the new parties and one bill per READY row, in one transaction, and writes
 *            one audit entry for the batch. A batch commits at most once.
 *   rollback deletes what the batch created, in one transaction, only while nothing has been
 *            recorded against those bills (receipts, adjustments, credit notes, follow-ups,
 *            promises, vendor payments). One audit entry holds the deleted bills.
 *
 *   columns  (P3-T1b) a layout the person mapped before (same header signature) is used first;
 *            otherwise the header is found automatically. When it can't be, or the person asks,
 *            preview returns the file's first rows so they can choose; their choice can be
 *            remembered (ImportMapping). The file itself is never stored.
 *
 * All writes run in withTenantTransaction; reads take the tenant-scoped client.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  checkColumns,
  findHeader,
  looksLikeHeadings,
  headerSignature,
  HEADER_SEARCH_ROWS,
  parseBills,
  sampleRows,
  type Cell,
  type Columns,
} from "@/lib/domain/imports/bills";
import { partyKey, planBillImport, type StagedBill } from "@/lib/domain/imports/plan";
import { rowsFromFile, UnsupportedFileError } from "@/lib/imports/readRows";
import { add, d, zero, type Decimal } from "@/lib/money";
import { parseDateOnly } from "@/lib/utils/date";
import { writeAudit } from "@/lib/audit";
import { withTenantTransaction, type getTenantClient } from "@/lib/db/tenant";

type Db = ReturnType<typeof getTenantClient>;
// reason: interactive transaction client type is not exported by Prisma (see withTenantTransaction)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any;

export type BillImportKind = "CUSTOMER_OUTSTANDING" | "VENDOR_OUTSTANDING";

/** Largest file accepted (bytes). A year of Tally outstanding bills is far below this. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** Most rows staged from one file. */
export const MAX_IMPORT_ROWS = 5000;

/** What the column picker needs: the file's first rows and a starting guess. */
export type ColumnsPrompt = { rows: string[][]; guess: Columns | null };

export type PreviewResult =
  | {
      ok: true;
      batchId: string;
      readyCount: number;
      readyTotal: Decimal;
      newParties: number;
      columnsFrom: "detected" | "saved" | "chosen";
    }
  | { ok: false; error: string; chooseColumns?: ColumnsPrompt };

const SavedColumns = z.object({
  party: z.number().int().min(0),
  amount: z.number().int().min(0),
  ref: z.number().int().min(0).optional(),
  billDate: z.number().int().min(0).optional(),
  dueDate: z.number().int().min(0).optional(),
  overdue: z.number().int().min(0).optional(),
});

/** Columns the picker can show (the file's first 30). */
const PICKER_COLUMNS = 30;

/** Drops guessed columns the picker can't show, so they aren't silently sent back empty. */
function pickerGuess(g: Columns | null): Columns | null {
  if (!g) return null;
  const cols = Object.fromEntries(Object.entries(g.cols).filter(([, v]) => v !== undefined && v < PICKER_COLUMNS));
  return { headerRow: g.headerRow, cols };
}

/** A layout this company mapped before whose header row appears in this file, if any. */
async function savedColumns(db: Db | Tx, kind: BillImportKind, cells: Cell[][]): Promise<Columns | null> {
  const saved: { signature: string; columns: unknown }[] = await db.importMapping.findMany({
    where: { kind },
    select: { signature: true, columns: true },
  });
  if (!saved.length) return null;
  const bySignature = new Map(saved.map((m) => [m.signature, m.columns]));
  for (let r = 0; r < Math.min(cells.length, HEADER_SEARCH_ROWS); r++) {
    const hit = bySignature.get(headerSignature(cells[r]));
    if (hit === undefined) continue;
    const cols = SavedColumns.safeParse(hit);
    const columns = cols.success ? { headerRow: r, cols: cols.data } : null;
    if (columns && !checkColumns(cells, columns)) return columns;
  }
  return null;
}

export type CommitResult =
  | { ok: true; created: number; newParties: number; total: Decimal }
  | { ok: false; error: "NOT_FOUND" | "NOT_PREVIEWED" | "NOTHING_TO_IMPORT" | "CONFLICT" | "PARTY_GONE" };

export type MatchResult =
  | { ok: true; rows: number; partyName: string | null }
  | { ok: false; error: "NOT_FOUND" | "NOT_PREVIEWED" | "PARTY_NOT_FOUND" | "NO_ROWS" };

export type RollbackResult =
  | { ok: true; deletedBills: number; deletedParties: number }
  | { ok: false; error: "NOT_FOUND" | "NOT_COMMITTED" }
  | { ok: false; error: "IN_USE"; detail: string };

class Refused extends Error {
  constructor(readonly result: Exclude<RollbackResult, { ok: true }> | Exclude<CommitResult, { ok: true }>) {
    super(result.error);
  }
}

const isVendor = (kind: BillImportKind) => kind === "VENDOR_OUTSTANDING";

/** Existing parties (normalised name → id) and already-imported bill keys, for planning. */
async function existingFor(db: Db | Tx, kind: BillImportKind) {
  const parties: { id: string; name: string }[] = isVendor(kind)
    ? await db.vendor.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } })
    : await db.customer.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  const existingParties = new Map<string, string>();
  // Oldest first wins when two parties normalise to the same name.
  for (const p of parties) if (!existingParties.has(partyKey(p.name))) existingParties.set(partyKey(p.name), p.id);
  const bills: { externalRef: string | null }[] = isVendor(kind)
    ? await db.vendorInvoice.findMany({ where: { externalRef: { not: null } }, select: { externalRef: true } })
    : await db.invoice.findMany({ where: { externalRef: { not: null } }, select: { externalRef: true } });
  return { existingParties, existingBillKeys: new Set(bills.map((b) => b.externalRef!)) };
}

/** Parses and stages a file. Writes only the batch and its rows. */
export async function previewImport(
  db: Db,
  input: {
    orgId: string;
    actorId: string;
    kind: BillImportKind;
    fileName: string;
    bytes: Uint8Array;
    asOf: Date;
    defaultCreditDays: number;
    /** The person's column choice (from the column picker). */
    columns?: Columns;
    /** Save `columns` for files with the same header row. */
    rememberColumns?: boolean;
    /** Show the column picker even if the header is found. */
    chooseColumns?: boolean;
  }
): Promise<PreviewResult> {
  if (input.bytes.byteLength === 0) return { ok: false, error: "The file is empty." };
  if (input.bytes.byteLength > MAX_IMPORT_BYTES) return { ok: false, error: "The file is larger than 5 MB." };
  let cells;
  try {
    cells = await rowsFromFile(input.fileName, input.bytes);
  } catch (e) {
    if (e instanceof UnsupportedFileError) return { ok: false, error: e.message };
    return { ok: false, error: "Couldn't read the file. Save it again from Tally/Excel as .xlsx or .csv." };
  }
  if (cells.length > MAX_IMPORT_ROWS) return { ok: false, error: `The file has more than ${MAX_IMPORT_ROWS} rows; split it.` };

  const saved = input.columns ? null : await savedColumns(db, input.kind, cells);
  const columns = input.columns ?? saved ?? undefined;
  const prompt = (error: string): PreviewResult => {
    const found = findHeader(cells);
    return {
      ok: false,
      error,
      chooseColumns: {
        rows: sampleRows(cells, HEADER_SEARCH_ROWS, PICKER_COLUMNS),
        guess: pickerGuess(input.columns ?? saved ?? (found ? { headerRow: found.row, cols: found.cols } : null)),
      },
    };
  };
  if (!input.columns && input.chooseColumns) return prompt("Choose which column holds what, then upload.");
  if (!columns && !findHeader(cells))
    return prompt("Couldn't find the column headings. Choose the heading row and columns below.");

  const parsed = parseBills(cells, {
    kind: isVendor(input.kind) ? "payable" : "receivable",
    asOf: input.asOf,
    defaultCreditDays: input.defaultCreditDays,
    columns,
  });
  // A chosen or remembered layout that doesn't read: show the picker again, starting from it.
  if (!parsed.ok) return input.columns || saved ? prompt(parsed.error) : { ok: false, error: parsed.error };

  const plan = planBillImport({ bills: parsed.bills, skipped: parsed.skipped, ...(await existingFor(db, input.kind)) });
  const fileSha256 = createHash("sha256").update(input.bytes).digest("hex");

  const batchId = await withTenantTransaction(input.orgId, async (tx) => {
    const batch = await tx.importBatch.create({
      data: {
        kind: input.kind,
        fileName: input.fileName.slice(0, 200),
        fileSha256,
        asOf: input.asOf,
        rowCount: plan.rows.length,
        readyCount: plan.readyCount,
        readyTotal: plan.readyTotal,
        createdById: input.actorId,
      },
    });
    const headerRow = input.columns ? cells[input.columns.headerRow] : null;
    const signature = headerRow && input.rememberColumns && looksLikeHeadings(headerRow) ? headerSignature(headerRow) : "";
    if (input.columns && signature) {
      // upsert: two submits at once (double click, two tabs) can't both create it.
      await tx.importMapping.upsert({
        where: { organizationId_kind_signature: { organizationId: input.orgId, kind: input.kind, signature } },
        update: { columns: input.columns.cols },
        create: { kind: input.kind, signature, columns: input.columns.cols, createdById: input.actorId },
      });
    }
    if (plan.rows.length) {
      await tx.importRow.createMany({
        data: plan.rows.map((r) => ({
          batchId: batch.id,
          rowNumber: r.rowNumber,
          status: r.status,
          data: r.data ?? undefined,
          message: r.message,
        })),
      });
    }
    return batch.id as string;
  });
  return {
    ok: true,
    batchId,
    readyCount: plan.readyCount,
    readyTotal: plan.readyTotal,
    newParties: plan.newParties,
    columnsFrom: input.columns ? "chosen" : saved ? "saved" : "detected",
  };
}

/** Creates the batch's READY bills (and new parties) in one transaction. Commits at most once. */
export async function commitImport(orgId: string, actorId: string, batchId: string): Promise<CommitResult> {
  try {
    return await withTenantTransaction(orgId, async (tx) => {
      const batch = await tx.importBatch.findUnique({ where: { id: batchId } });
      if (!batch) throw new Refused({ ok: false, error: "NOT_FOUND" });
      // Claim the batch: of two concurrent commits, only one sees PREVIEWED.
      const claimed = await tx.importBatch.updateMany({
        where: { id: batchId, status: "PREVIEWED" },
        data: { status: "COMMITTED", committedAt: new Date(), committedById: actorId },
      });
      if (claimed.count !== 1) throw new Refused({ ok: false, error: "NOT_PREVIEWED" });
      const kind = batch.kind as BillImportKind;

      const staged: { id: string; rowNumber: number; data: StagedBill }[] = await tx.importRow.findMany({
        where: { batchId, status: "READY" },
        orderBy: { rowNumber: "asc" },
        select: { id: true, rowNumber: true, data: true },
      });
      // Re-check against what exists now: another import may have committed the same bills,
      // or created the same parties, since this one was previewed.
      const now = await existingFor(tx, kind);
      const duplicates = staged.filter((r) => now.existingBillKeys.has(r.data.billKey));
      if (duplicates.length) {
        await tx.importRow.updateMany({
          where: { id: { in: duplicates.map((r) => r.id) } },
          data: { status: "DUPLICATE", message: "imported by another batch after this preview; skipped" },
        });
      }
      const toCreate = staged.filter((r) => !now.existingBillKeys.has(r.data.billKey));
      if (toCreate.length === 0) throw new Refused({ ok: false, error: "NOTHING_TO_IMPORT" });

      // New parties, named as in the file (first spelling seen).
      const partyIds = new Map(now.existingParties);
      // Names the person matched to an existing party (P3-T3): that party must still exist.
      const matched = new Map<string, string>();
      for (const r of toCreate) if (r.data.matchedPartyId) matched.set(r.data.partyKey, r.data.matchedPartyId);
      if (matched.size) {
        const ids = [...new Set(matched.values())];
        const found: { id: string }[] = isVendor(kind)
          ? await tx.vendor.findMany({ where: { id: { in: ids } }, select: { id: true } })
          : await tx.customer.findMany({ where: { id: { in: ids } }, select: { id: true } });
        if (found.length !== ids.length) throw new Refused({ ok: false, error: "PARTY_GONE" });
        for (const [key, id] of matched) partyIds.set(key, id);
      }
      // A matched name's bills were keyed under the file's spelling, so an earlier import under
      // another spelling (or a bill typed in) isn't caught by billKey: also skip a bill whose number
      // the chosen party already has.
      const sameNumber = new Set<string>();
      if (matched.size) {
        const ids = [...new Set(matched.values())];
        const have: { partyId: string; invoiceNo: string }[] = isVendor(kind)
          ? (await tx.vendorInvoice.findMany({ where: { vendorId: { in: ids } }, select: { vendorId: true, invoiceNo: true } })).map(
              (b: { vendorId: string; invoiceNo: string }) => ({ partyId: b.vendorId, invoiceNo: b.invoiceNo })
            )
          : (await tx.invoice.findMany({ where: { customerId: { in: ids } }, select: { customerId: true, invoiceNo: true } })).map(
              (b: { customerId: string; invoiceNo: string }) => ({ partyId: b.customerId, invoiceNo: b.invoiceNo })
            );
        for (const b of have) sameNumber.add(`${b.partyId}|${b.invoiceNo.trim().toLowerCase()}`);
      }
      const repeatsByNumber = toCreate.filter(
        (r) => r.data.matchedPartyId && r.data.ref && sameNumber.has(`${r.data.matchedPartyId}|${r.data.ref.trim().toLowerCase()}`)
      );
      if (repeatsByNumber.length) {
        await tx.importRow.updateMany({
          where: { id: { in: repeatsByNumber.map((r) => r.id) } },
          data: { status: "DUPLICATE", message: "this party already has a bill with this number; skipped" },
        });
        const skip = new Set(repeatsByNumber.map((r) => r.id));
        toCreate.splice(0, toCreate.length, ...toCreate.filter((r) => !skip.has(r.id)));
        if (toCreate.length === 0) throw new Refused({ ok: false, error: "NOTHING_TO_IMPORT" });
      }
      const newNames = new Map<string, string>();
      const createdParties: { id: string; name: string }[] = [];
      for (const r of toCreate) if (!partyIds.has(r.data.partyKey) && !newNames.has(r.data.partyKey)) newNames.set(r.data.partyKey, r.data.party);
      if (newNames.size) {
        const data = [...newNames.values()].map((name) => ({ name, importBatchId: batchId }));
        const created: { id: string; name: string }[] = isVendor(kind)
          ? await tx.vendor.createManyAndReturn({ data, select: { id: true, name: true } })
          : await tx.customer.createManyAndReturn({ data, select: { id: true, name: true } });
        for (const p of created) partyIds.set(partyKey(p.name), p.id);
        createdParties.push(...created);
      }

      const asOf = batch.asOf as Date;
      let total = zero();
      const bills = toCreate.map((r) => {
        const amount = d(r.data.amount);
        total = add(total, amount);
        const dueDate = parseDateOnly(r.data.dueDate)!;
        const billDate = r.data.billDate ? parseDateOnly(r.data.billDate)! : dueDate < asOf ? dueDate : asOf;
        const common = {
          invoiceNo: r.data.ref || `Imported row ${r.rowNumber}`,
          invoiceDate: billDate,
          dueDate,
          // The file gives what is still pending, not the original bill: imported as a bill of
          // that amount with nothing paid (ADR 0005). GST is unknown, so left empty.
          invoiceAmount: amount,
          paidAmount: zero(),
          outstandingAmount: amount,
          status: "UNPAID",
          importBatchId: batchId,
          externalRef: r.data.billKey,
        };
        return isVendor(kind)
          ? { ...common, vendorId: partyIds.get(r.data.partyKey)!, isGstEligible: false }
          : { ...common, customerId: partyIds.get(r.data.partyKey)! };
      });
      const audit = (ids: { id: string }[]) => ({
        actorId,
        entity: "ImportBatch" as const,
        entityId: batchId,
        action: "UPDATE" as const,
        before: { status: "PREVIEWED" },
        after: {
          status: "COMMITTED",
          kind,
          fileName: batch.fileName,
          bills: ids.length,
          total,
          newParties: createdParties,
          matchedParties: [...matched].map(([key, id]) => ({ fileName: toCreate.find((r) => r.data.partyKey === key)!.data.party, id })),
          billIds: ids.map((b) => b.id),
        },
      });
      let createdBills: { id: string }[];
      if (isVendor(kind)) {
        createdBills = await tx.vendorInvoice.createManyAndReturn({ data: bills, select: { id: true } });
        await writeAudit(tx, audit(createdBills));
      } else {
        createdBills = await tx.invoice.createManyAndReturn({ data: bills, select: { id: true } });
        await writeAudit(tx, audit(createdBills));
      }
      return { ok: true as const, created: createdBills.length, newParties: newNames.size, total };
    });
  } catch (e) {
    if (e instanceof Refused) return e.result as CommitResult;
    // Another batch committed one of these bills between our re-check and our insert: the
    // unique (organizationId, externalRef) index refused it and nothing was written.
    if ((e as { code?: string })?.code === "P2002") return { ok: false, error: "CONFLICT" };
    throw e;
  }
}

const NEW_OR_MATCHED = /^(new party|same as .* \(your choice\))/;

/**
 * P3-T3: the person says a new name in a previewed file is an existing party (partyId), or undoes
 * that (null). Changes only the staged rows of that name; commit then uses the party.
 */
export async function matchParty(
  orgId: string,
  batchId: string,
  key: string,
  partyId: string | null
): Promise<MatchResult> {
  return withTenantTransaction(orgId, async (tx) => {
    const batch = await tx.importBatch.findUnique({ where: { id: batchId }, select: { kind: true } });
    if (!batch) return { ok: false, error: "NOT_FOUND" } as const;
    // Lock the batch row so a commit can't read the rows halfway through this change.
    const open = await tx.importBatch.updateMany({ where: { id: batchId, status: "PREVIEWED" }, data: { status: "PREVIEWED" } });
    if (open.count !== 1) return { ok: false, error: "NOT_PREVIEWED" } as const;
    let party: { id: string; name: string } | null = null;
    if (partyId) {
      const where = { id: partyId };
      party = isVendor(batch.kind as BillImportKind)
        ? await tx.vendor.findUnique({ where, select: { id: true, name: true } })
        : await tx.customer.findUnique({ where, select: { id: true, name: true } });
      if (!party) return { ok: false, error: "PARTY_NOT_FOUND" } as const;
    }
    const rows: { id: string; data: StagedBill; message: string | null }[] = await tx.importRow.findMany({
      where: { batchId, status: "READY", data: { path: ["partyKey"], equals: key } },
      select: { id: true, data: true, message: true },
    });
    const mine = rows.filter((r) => r.data.partyId === null);
    if (!mine.length) return { ok: false, error: "NO_ROWS" } as const;
    for (const r of mine) {
      const data: StagedBill = { ...r.data };
      delete data.matchedPartyId;
      delete data.matchedPartyName;
      if (party) Object.assign(data, { matchedPartyId: party.id, matchedPartyName: party.name });
      const label = party ? `same as ${party.name} (your choice)` : "new party";
      await tx.importRow.update({
        where: { id: r.id },
        // A function, so "$&" etc. in a party name is not read as a replacement pattern.
        data: { data, message: (r.message ?? "new party").replace(NEW_OR_MATCHED, () => label) },
      });
    }
    return { ok: true, rows: mine.length, partyName: party?.name ?? null } as const;
  });
}

/** Deletes everything a committed batch created, if nothing has been recorded against it. */
export async function rollbackImport(orgId: string, actorId: string, batchId: string): Promise<RollbackResult> {
  try {
    return await withTenantTransaction(orgId, async (tx) => {
      const batch = await tx.importBatch.findUnique({ where: { id: batchId } });
      if (!batch) throw new Refused({ ok: false, error: "NOT_FOUND" });
      const claimed = await tx.importBatch.updateMany({
        where: { id: batchId, status: "COMMITTED" },
        data: { status: "ROLLED_BACK", rolledBackAt: new Date(), rolledBackById: actorId },
      });
      if (claimed.count !== 1) throw new Refused({ ok: false, error: "NOT_COMMITTED" });
      const vendor = isVendor(batch.kind as BillImportKind);
      const ofBatch = { importBatchId: batchId };

      const inUse: [string, number][] = vendor
        ? [["vendor payment", await tx.vendorPayment.count({ where: { vendorInvoice: ofBatch } })]]
        : [
            ["receipt", await tx.receiptAllocation.count({ where: { invoice: ofBatch } })],
            ["old payment", await tx.paymentEntry.count({ where: { invoice: ofBatch } })],
            ["adjustment", await tx.adjustment.count({ where: { invoice: ofBatch } })],
            ["credit note", await tx.creditNote.count({ where: { invoice: ofBatch } })],
            ["follow-up", await tx.followUp.count({ where: { invoice: ofBatch } })],
            ["promise", await tx.paymentPromise.count({ where: { invoice: ofBatch } })],
          ];
      const used = inUse.filter(([, n]) => n > 0);
      if (used.length) {
        throw new Refused({
          ok: false,
          error: "IN_USE",
          detail: used.map(([what, n]) => `${n} ${what}${n === 1 ? "" : "s"}`).join(", "),
        });
      }

      const audit = (bills: unknown[], deletedParties: { id: string; name: string }[]) => ({
        actorId,
        entity: "ImportBatch" as const,
        entityId: batchId,
        action: "UPDATE" as const,
        before: { status: "COMMITTED", bills },
        after: { status: "ROLLED_BACK", deletedBills: bills.length, deletedParties },
      });
      // Parties the batch created are deleted too, unless something else now refers to them.
      let deleted: { count: number };
      let parties: { id: string; name: string }[];
      const pick = { select: { id: true, name: true } };
      if (vendor) {
        const before = await tx.vendorInvoice.findMany({ where: ofBatch });
        deleted = await tx.vendorInvoice.deleteMany({ where: ofBatch });
        parties = await tx.vendor.findMany({ where: { ...ofBatch, invoices: { none: {} }, expenses: { none: {} } }, ...pick });
        await tx.vendor.deleteMany({ where: { id: { in: parties.map((x) => x.id) } } });
        await writeAudit(tx, audit(before, parties));
      } else {
        const before = await tx.invoice.findMany({ where: ofBatch });
        deleted = await tx.invoice.deleteMany({ where: ofBatch });
        parties = await tx.customer.findMany({
          where: { ...ofBatch, invoices: { none: {} }, receipts: { none: {} }, creditNotes: { none: {} }, promises: { none: {} } },
          ...pick,
        });
        await tx.customer.deleteMany({ where: { id: { in: parties.map((x) => x.id) } } });
        await writeAudit(tx, audit(before, parties));
      }
      return { ok: true as const, deletedBills: deleted.count, deletedParties: parties.length };
    });
  } catch (e) {
    if (e instanceof Refused) return e.result as RollbackResult;
    throw e;
  }
}

/** Drops a preview that won't be committed. */
export async function discardImport(orgId: string, batchId: string): Promise<boolean> {
  return withTenantTransaction(orgId, async (tx) => {
    const r = await tx.importBatch.updateMany({ where: { id: batchId, status: "PREVIEWED" }, data: { status: "DISCARDED" } });
    return r.count === 1;
  });
}
