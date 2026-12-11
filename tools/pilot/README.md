# Pilot script: Weekly Cash Plan from Tally exports (PX-T1)

**Throwaway.** Not part of the app; no database, no login. It exists to test whether owners value a Monday cash plan *before* the real importer (Phase 3) and forecast (Phase 4) are built. Delete it or fold it into the real code after Phase 4 (DEVELOPMENT_PLAN / PLAYBOOK §6b).

## What the owner gets
A one-page A4 PDF:
1. Cash today, what customers owe (and how much is overdue), what you owe vendors, the lowest balance ahead.
2. A 13-week chart of the expected closing balance (bars) and the balance if customers pay slowly (dots), with the first short week called out.
3. **Chase this week:** up to 10 customers ranked by overdue amount × days overdue.
4. **Bills to pay:** vendor bills overdue or due in the next 14 days.
5. Assumptions, and the disclaimer from `docs/domain/compliance-rules.md`.

It does **not** show 43B(h) or GST ITC deadlines: those rules are still "CA review: pending", so they can't appear in anything a customer sees.

## Each Monday, per pilot firm
1. Ask the firm for, from Tally (Gateway → Display More Reports → Statements of Accounts → Outstandings):
   - **Bills Receivable** → export (Alt+E) as Excel (`.xlsx`) or CSV
   - **Bills Payable** → same
   - Today's **bank balance** (one number; all accounts added up)
   - Once: their fixed monthly payments (salary, rent, EMI) with day of month
2. Save the files under `tools/pilot/data/<firm>/` (this folder is **git-ignored**: never commit customer files).
3. Run:
   ```bash
   npm run pilot:plan -- \
     --name "Firm name" --bank 450000 \
     --receivables tools/pilot/data/firm/receivable.xlsx \
     --payables tools/pilot/data/firm/payable.xlsx \
     --commitments tools/pilot/data/firm/fixed.csv \
     --out tools/pilot/data/firm/plan-2026-12-07.pdf
   ```
4. Read the console output: it lists every skipped row and why. Fix the file or note it.
5. Send the PDF on WhatsApp yourself. Log in your pilot sheet: sent, opened, action taken, ₹ collected (needed for the week-12 go/no-go, PLAYBOOK §6c).

Try it now with the sample data: `npm run pilot:plan -- --name "Sample" --bank 350000 --receivables tools/pilot/fixtures/receivables.csv --payables tools/pilot/fixtures/payables.csv --commitments tools/pilot/fixtures/commitments.csv --as-of 2026-12-07`

## Options
| Flag | Default | Meaning |
|---|---|---|
| `--name` | (required) | Business name on the plan |
| `--bank` | (required) | Bank balance today, e.g. `450000` or `4,50,000.00`. Overdrawn / cash-credit account: write it with `=`, e.g. `--bank=-50000` |
| `--receivables` | (required) | Bills Receivable export, `.xlsx` or `.csv` (`.xls`: open and save as `.xlsx`) |
| `--payables` | none | Bills Payable export |
| `--commitments` | none | CSV with columns `name,amount,day` (day of month 1–31; 31 = month end) |
| `--as-of` | today (India) | Plan date, `dd-mm-yyyy` or `yyyy-mm-dd` |
| `--lag` | 15 | Days after due date customers usually pay |
| `--slow-lag` | 30 | Same, for the "pay slowly" dots (must be ≥ `--lag`) |
| `--credit-days` | 30 | Used when a row has no due date and no overdue days: due = bill date + this |
| `--out` | `weekly-plan-<name>-<date>.pdf` | Output file |

## What the file reader accepts
- Header row anywhere in the first 20 rows, found by name: party (`Party's Name`, `Party`, `Customer`, `Vendor`, `Particulars` …), amount (`Pending Amount`, `Balance`, `Outstanding`, `Amount` …, in that order of preference, so `Pending Amount` wins over an original `Amount` column), and optionally `Date`, `Ref. No.`, `Due on`, `Overdue by days` (`56` or `56 days`).
- Indian amounts (`1,23,456.78`), with `Dr`/`Cr`. Receivables: `Dr` counts, `Cr` (advance) is skipped. Payables: the reverse.
- Dates `dd-mm-yyyy`, `dd/mm/yy`, `1-Apr-26`, `yyyy-mm-dd`, or Excel date cells. Numeric dates are always read **day first** (Indian order): `05/12/2026` is 5 December. A date that can't be read (e.g. `Dec 5 2026`, `12/13/2026`) makes the row **skipped with a reason**, never silently estimated.
- `Total`, `Sub Total`, `Grand Total`, `Opening Balance`, `Closing Balance`, `Carried/Brought Forward` rows are ignored.
- Not supported yet: separate Debit and Credit columns with no balance column, or a header split over two rows. Both stop with "Couldn't find the header row"; re-export with a single Pending Amount column.
- The tables show the top 10 customers and 12 bills; a "+N more" row gives the rest. Totals always include everything.

## How the numbers are worked out (simplified spec D4)
- Week 1 starts on the Monday of the plan date; 13 weeks.
- A customer bill not yet due is expected **due date + lag**. An overdue bill is expected **today + max(lag − days overdue, 7)**, so overdue money is never dropped and never expected sooner than a week.
- Vendor bills are paid on the due date; overdue ones in week 1. Fixed payments on their day each month.
- Closing balance = previous closing + receipts − vendor payments − fixed payments, starting from the bank balance.
- Only bills open today are counted; new sales and purchases are not (stated on the plan).

**Worked example** (also a unit test): bank ₹1,00,000; customer bill ₹50,000 due 10 Dec; vendor bill ₹1,20,000 overdue; rent ₹10,000 on the 5th; plan date Mon 07 Dec 2026.
Week of 07 Dec: 1,00,000 − 1,20,000 = **−₹20,000 → shortfall ₹20,000**. Week of 21 Dec: customer pays (10 Dec + 15 = 25 Dec) → ₹30,000. Week of 04 Jan: rent → ₹20,000.

## Code
`parse.ts` (header/amount/date parsing, pure) · `read.ts` (CSV/xlsx → cells) · `plan.ts` (forecast, chase and pay lists, pure) · `pdf.ts` (jsPDF) · `weekly-plan.ts` (CLI, zod-validated). Tests: `tests/unit/pilot.test.ts`. Money is `Decimal` throughout (`lib/money.ts`); calendar dates use `lib/utils/date.ts`.
