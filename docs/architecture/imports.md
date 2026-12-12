# Imports (P3-T1a, ADR 0005)

Code:
- `lib/domain/imports/bills.ts`: parse Tally/Busy outstanding bills (pure).
- `lib/domain/imports/plan.ts`: decide what each row does (pure).
- `lib/imports/readRows.ts`: .xlsx / .csv to cells.
- `lib/services/importService.ts`: preview, commit, rollback, discard.

## Flow
```
upload ─▶ preview (parse + plan + stage rows) ─▶ commit (one transaction) ─▶ [rollback (one transaction)]
                         └──────────────▶ discard
```

## File kinds (plan D8)
| Kind | Status | Required columns (any of these headers) | Creates |
|---|---|---|---|
| `CUSTOMER_OUTSTANDING` | **built** | party ("Party's Name", "Party", "Customer", "Particulars"…), amount ("Pending Amount", "Balance", "Outstanding"…); a due date, overdue days or bill date | `Customer` (if new) + `Invoice` |
| `VENDOR_OUTSTANDING` | **built** | same, from Bills Payable | `Vendor` (if new) + `VendorInvoice` |
| `PARTY_MASTER` | later (P3-T2) | — | — |
| `BANK_BALANCE_CSV` | later (Phase 4) | — | — |

Header aliases and their priority order are listed in `bills.ts` (`ALIASES`). The header row is searched for in the first 20 rows.

## Rules for each row
- **Amounts:** Indian grouping (`1,23,456.78`) is accepted. A "Dr"/"Cr" suffix gives the side. The natural side is positive (Dr for receivables, Cr for payables). The other side is an advance and is **SKIPPED**.
- **Dates:** dd-mm-yyyy, 1-Apr-2026 or Excel date cells. A date that is there but unreadable is an **ERROR**; it is never guessed.
- **Due date:** taken from the due column. Failing that, it is the as-on date minus the overdue days. Failing that, it is the bill date plus the default credit days.
- **Summary lines** (Grand Total, Opening/Closing Balance, c/f, b/f) are ignored.
- **Party:** matched to an existing party by normalised name (case, spaces and trailing dots ignored). If there's no match, a new party is created.
- **Identity:** `billKey` = party + reference.
  - With no reference, it is party + bill date (or due date) + amount. Identical bills in one file become `#2`, `#3`…, so two genuine ₹10,000 bills are both imported.
  - Bills without a number are flagged "no bill number". Across files they're matched less reliably: a paid bill and a new one with the same date and amount look alike.
  - The same key already imported gives **DUPLICATE** (skipped).
  - The same bill number twice for one party in a file gives **ERROR** on the second line.
- **Encoding:** CSV is read as UTF-8, falling back to Windows-1252 (what Excel on Windows often saves). Excel error cells (#N/A) count as empty.
- **Created bill:**
  - `invoiceNo` is the reference, or "Imported row N" when there is none.
  - The invoice date is the bill date. Without one, it is the due date or the as-on date, whichever is earlier.
  - Amount and outstanding are both the pending amount. Paid is 0, status UNPAID, GST empty.
  - Vendor bills are imported with "GST eligible" off.

## Commit and rollback
- **Commit:** claims the batch (PREVIEWED → COMMITTED), re-checks duplicates, creates new parties and the bills, and writes one audit entry listing the bill ids and the new parties (ids and names).
  - A second commit gets `NOT_PREVIEWED`.
  - If no rows are left to create, it returns `NOTHING_TO_IMPORT` and the batch stays a preview.
  - If another batch inserts one of the same bills at the same moment, the unique index refuses it, nothing is written, and the result is `CONFLICT`. Preview again.
- **Rollback:** claims the batch (COMMITTED → ROLLED_BACK).
  - It refuses with `IN_USE` ("1 follow-up", "2 receipts", …) if anything was recorded against the bills: receipts, old payments, adjustments, credit notes, follow-ups, promises, or vendor payments.
  - Otherwise it deletes the bills, plus the parties the batch created that nothing else uses, and writes one audit entry with the deleted rows.
  - After a rollback the same file imports again as new, so no residue is left.

## Worked example (the pilot's `receivables.csv`, as on 07-12-2026)
- The file has 10 lines under the header: 9 bills and 1 advance (ADV/0012, ₹25,000.00 Cr). The Grand Total line is ignored.
- Preview: 9 READY totalling ₹12,61,550.50 and 1 SKIPPED. That is 4 new customers, because "Gupta Hardware" matches the existing "gupta  hardware".
- **Reconciling to the file:** the file's Grand Total is ₹12,36,550.50 Dr. That equals the ready total of ₹12,61,550.50 minus the skipped advance of ₹25,000.00.
- Uploading the same file again: 9 DUPLICATE, nothing to import.
- Rollback: 9 bills and 4 customers deleted. The existing Gupta Hardware stays.

## Choosing columns (P3-T1b)
Order for each upload: **remembered layout** (this company, this file kind, a row in the first 20 whose signature matches) → **automatic header search** (aliases like "Party's Name", "Pending Amount") → **ask**. Asking returns the first 20 rows (as text, at most 30 columns) and a guess; the form shows the column picker and sends the same file again with `col_headerRow`, `col_party`, `col_amount` (required), `col_ref`, `col_billDate`, `col_dueDate`, `col_overdue`, and `rememberColumns`. A bad choice ("Choose the column with the amount.", a column twice, a column outside the file) shows the picker again with the problem.

- **Signature:** header cells normalised (trim, lower case, single spaces), trailing empty cells dropped, joined by "|". Example: `Khata | Bill | Bakaya Rs | Mudat` → `khata|bill|bakaya rs|mudat`.
- Only a row that reads like headings is remembered (text only: no cell that is a date, an amount or starts with a digit), so a layout never holds a line of the file's data. Saving is an upsert, so two submits at once keep one layout.
- A remembered layout that doesn't fit a file (a column past the file's width) is ignored, and the automatic search runs. The preview then says "Columns: as you chose before…" when a remembered layout was used.
- The picker shows the first 30 columns; a guess beyond them is left for the person to choose.
- "Wrong party or amount column?" on a preview opens the upload with the picker (`/imports/new?choose=1`).

Worked example (test `choosing and remembering columns`): a payables file with headings Khata, Bill, Bakaya Rs, Mudat isn't recognised, so the picker is shown. The owner picks A = party, B = bill no., C = amount, D = due date and ticks Remember: 2 bills ready (₹1,85,000.00 and ₹64,500.50). The next upload of the same layout previews straight away ("saved").

## Party matching (P3-T3)
A name in the file joins an existing customer/vendor **automatically only when its partyKey is equal** (case, spaces, trailing dots). Anything looser is a suggestion the person confirms on the preview page (**Check these names**). We never join on a guess: joining two different firms puts one firm's bills on the other's account.

Rules (`lib/domain/imports/matching.ts`):
- **Match name:** partyKey, then drop a leading "M/s", "&" → "and", punctuation → space (letters, Devanagari vowel signs and digits are kept), shree/shri/sri/sree → shri, expand engg/mfg/intl/bros, drop legal words at the end (pvt, private, ltd, limited, llp, co, company, प्रा, लि, प्राइवेट, लिमिटेड). A name of only punctuation matches nothing.
- **Core:** the match name without generic trade words (traders, trading, enterprises, industries, agency/agencies, works, sons, brothers, corporation, stores, distributors, suppliers, udyog, india…); the whole name if nothing is left.
- **Score:** 1 if the match names are equal ("same name apart from M/s, Pvt Ltd, spelling"); otherwise 0.7 × Dice(core) + 0.3 × Dice(match name), where Dice compares pairs of letters (0–1).
- **Suggested** when score ≥ 0.75; best 3, best first. Computed when the page is shown, against the company's parties at that moment (never another company's). Parties are prepared once and indexed by letter pairs, so 500 new names against 3,000 parties take about half a second.

| File name | Existing party | Score | Suggested? |
|---|---|---|---|
| M/s Mehta Steels Pvt. Ltd. | Mehta Steels | 1.00 (same name) | yes |
| Gupta Hardwares | Gupta Hardware | 0.96 | yes |
| Om Traders | Om Trading | 0.90 | yes |
| Gupta Electricals | Gupta Hardware | 0.34 | no |
| Sai Enterprises | Shiv Enterprises | 0.23 | no |

**Choosing:** the choice is stored on the staged rows of that name (`matchedPartyId`, `matchedPartyName` in `ImportRow.data`; no migration) and their note changes to "same as X (your choice)". It can be changed back to "new" until the import is committed. Saving a choice locks the batch row, so it can't interleave with a commit.

**Commit:** matched names use the chosen party and create none. Because bill keys use the file's spelling, a matched bill is also skipped (DUPLICATE, "this party already has a bill with this number") when the chosen party already has a bill with the same number, so re-importing under another spelling doesn't double a bill. Matched bills without a number can't be checked this way. If a chosen party was deleted meanwhile, the commit stops with nothing written ("PARTY_GONE"). The audit row lists `matchedParties: [{ fileName, id }]`. **Undo** removes the bills but never the matched party (it wasn't created by the import).

Worked example (test `party matching`): the company already has "M/s Kaveri Builders Pvt. Ltd." and "Raj Electrical". The pilot file previews 5 new names; Kaveri Builders (2 bills, ₹3,70,000.00) is suggested as the same name, Raj Electricals as close. The owner chooses Kaveri and leaves Raj as new: commit creates 9 bills and 4 new customers, and Kaveri's 2 bills go to the existing customer.

## Limits
5 MB and 5,000 rows per file. Only the first worksheet of an .xlsx is read. .xls is not supported (save it as .xlsx).

## Not yet
- UI (P3-T4).
- Remembered column mappings (P3-T1b).
- Party master and bank balance kinds.
- Importing advances as money on account.
- Updating amounts from a newer weekly file.
