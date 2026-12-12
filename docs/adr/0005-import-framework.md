# 0005. Import framework: staged batches, commit once, roll back by batch

- **Date:** 2026-12-12
- **Status:** Accepted
- **Task:** P3-T1a

## Context
Owners keep their books in Tally or Busy. Re-typing invoices kills adoption (plan A2), so the first data in the app has to come from their exports. An import must:
- show what it will do before doing it;
- never create the same bill twice when a file is uploaded again;
- be undoable as a whole if the wrong file was used.

There are no real customer files yet. The plan asks for 5. The pilot's parser (PX-T1) already reads Tally "Bills Receivable/Payable" layouts and is tested against sample files.

## Decision
1. **One batch per file** (`ImportBatch`). The status moves PREVIEWED → COMMITTED → ROLLED_BACK, or PREVIEWED → DISCARDED.
2. **Staging table `ImportRow`**: one row per file line. It holds a status (READY / DUPLICATE / SKIPPED / ERROR), the normalised values as JSON, and a message.
   - Errors live on the staged row rather than in a separate `ImportRowError` table, which is the plan's name for it. Each line has one outcome, so one table answers both "what will be imported" and "what went wrong".
3. **Planning is pure** (`lib/domain/imports/plan.ts`):
   - Each bill gets an identity, `billKey` = normalised party + reference. With no reference, it is party + bill date (or due date) + amount, numbered `#2`, `#3`… for identical bills in the same file.
   - The key is stored as `Invoice.externalRef` / `VendorInvoice.externalRef`, with a unique index on `(organizationId, externalRef)`. The plan's `(organizationId, kind, externalRef)` reduces to this, because each kind writes its own table.
4. **Commit runs in one transaction**:
   - It claims the batch with `UPDATE … WHERE status = 'PREVIEWED'`, so concurrent commits can't both run.
   - It re-checks duplicates and parties against what exists at that moment, then creates the new parties and the bills, each linked by `importBatchId`.
   - It writes **one audit entry for the batch**, listing the created bill ids and the total. Every bill points back to its batch.
5. **Rollback runs in one transaction**:
   - It is refused while anything has been recorded against the batch's bills: receipts, adjustments, credit notes, follow-ups, promises, or vendor payments. The message says what was found.
   - Otherwise it deletes the bills, plus the parties the batch created that nothing else refers to.
   - It writes one audit entry holding the deleted bill rows.
6. **Pending amount = the bill**: an outstanding export gives what is still owed, not the original invoice. A bill is imported as an invoice of that amount, with nothing paid and GST empty. Advances (Cr on receivables) are skipped for now.
7. **The pilot parser moves into the app**:
   - `lib/domain/imports/bills.ts` is the parser (pure).
   - `lib/imports/readRows.ts` turns a file into cells, using ExcelJS (already a dependency).
   - The pilot imports from there, so there is one parser, not two.
8. **Limits**: 5 MB and 5,000 rows per file.
9. **Matching**: party matching is exact after normalising (case, spaces, trailing dots). Fuzzy suggestions (P3-T3, done 2026-12-12) never merge automatically; the person chooses on the preview page (see docs/architecture/imports.md → Party matching).

### Alternatives considered
- **Writing straight to invoices with an "import" flag, without staging.** No preview is possible, and errors surface halfway through. Rejected.
- **Recomputing balances from a re-imported weekly file** (update amounts when a bill shrinks). That needs reconciliation with receipts recorded in the app, and is out of scope until real files show how owners use it. For now a re-upload is a no-op for known bills. See BACKLOG.
- **One audit row per imported bill.** That is a lot of rows for a single action. The batch entry plus the `importBatchId` on each bill answers "who imported this and when".

### Footprint & maintenance
No new dependency (ExcelJS was already used by exports). The migration `20261212090000_import_framework` is additive: two tables, three enums, nullable columns and two unique indexes on columns that are empty today.

## Consequences
- An owner can preview, import and undo a Tally outstanding file. Re-uploading is safe.
- Imported invoices have no GST split and no original amount. The cash plan doesn't need either; GST reports should ignore imported bills (they have `importBatchId` set).
- Rollback is impossible once the bills are in use. That is deliberate: undoing receipts silently would lose money records.
- Advances in the file are not imported yet, so a file's grand total equals the ready total minus the skipped advances (worked example in `docs/architecture/imports.md`).

## Addendum 2026-12-12 (P3-T1b): column choice
- When the header row can't be found (or the person asks), preview returns the file's first 20 rows and a guess instead of a batch; the person picks the heading row and the party/amount (required), bill no., bill date, due date and overdue columns. The upload form keeps the file selected and sends it again with the choice, so **the raw file is still never stored**.
- The choice can be remembered per organization and file kind, keyed by the header signature (`ImportMapping`). A remembered layout is used before the automatic header search; asking to choose starts from it, and choosing again replaces it.
- Alternatives rejected: storing the uploaded cells until mapping is done (keeps customer data we don't need); client-side parsing (would ship ExcelJS to the browser).
