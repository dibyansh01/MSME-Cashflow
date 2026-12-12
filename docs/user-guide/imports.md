# Import from Tally or Busy / डेटा आयात

Load your outstanding bills from Tally or Busy instead of typing them one by one. Open it from the sidebar: **System → Import Data**. Only the **Owner** and **Accounts** roles can import.

## 1. Export the report from Tally
- **What customers owe:** Gateway of Tally → Display More Reports → Statements of Accounts → Outstandings → **Bills Receivable**.
- **What you owe vendors:** the same path, then **Bills Payable**.
- Press **Alt+E** and export as **Excel (.xlsx)**. CSV also works. For an old `.xls` file, open it and save it as `.xlsx` first. The file can be up to 5 MB.

## 2. Upload / फ़ाइल अपलोड करें
**Import Data → Upload a file**:
- **The file contains / फ़ाइल में:** pick *What customers owe* or *What you owe vendors*.
- **Report date (as on):** the date the report was taken. Overdue days count back from this date. It can't be a future date.
- **Credit days:** used only for lines that have a bill date but no due date and no overdue days. The default is 30.

**Nothing is saved yet.** You see a preview first.

### If the app can't find the columns / कॉलम चुनें
Some exports have different headings (for example *Khata* instead of *Party's Name*). Then, under the form, the app shows the first rows of your file. Choose the **row with the column headings**, then which column has the **party name** and the **pending amount** (both needed), and, if the file has them, the bill no., bill date, due date and overdue days. Keep **Remember these columns** ticked: the next file with the same headings is read straight away. Press **Preview with these columns**.

Picked the wrong column? On the preview, press **Upload again and choose the columns**, then discard the old preview.

## 3. Check the preview
Every line of the file gets one status:

| Status | Meaning |
|---|---|
| **Ready / तैयार** | Will be imported. "new party" means the customer or vendor will be created. |
| **Already imported** | The same bill is already in the app, for example from last week's file. It is never created twice. |
| **Skipped** | An advance (money on account) or a zero balance. It is not counted as a bill. |
| **To fix / सुधारें** | Can't be read, for example a missing party or an unreadable date. The reason is shown on the line. |

Click a count to see only those lines. **Download the lines that won't be imported (CSV)** gives you the skipped and to-fix lines with the reason for each. Fix them in the file and upload it again.

**Worked example:** a Bills Receivable file has 9 bills worth ₹12,61,550.50 and one advance of ₹25,000. The preview shows 9 Ready (₹12,61,550.50) and 1 Skipped. The file's Grand Total of ₹12,36,550.50 is 12,61,550.50 − 25,000.

### Check these names / नाम जाँचें
If a name in the file is not exactly like one of your customers (or vendors) but looks close, for example *Kaveri Builders* in the file and *M/s Kaveri Builders Pvt. Ltd.* in the app, the preview asks you. For each name choose **Same as …** if it is the same firm, or **Create a new customer**, then press **Save**. Nothing is joined unless you choose it. You can change your choice until you import.

## 4. Import, or discard
- **Import N bills** creates the bills and any new parties in one go, for example: *"Imported 9 bills (₹12,61,550.50), 4 new parties."* The import is recorded in the Audit Log.
- **Discard preview** throws the preview away. Nothing was saved.

Existing customers and vendors with exactly the same name (ignoring capitals and extra spaces) are used automatically. Close names are only suggested; see *Check these names*.

## 5. Undo an import / आयात वापस लें
Open the import and tick **"Yes, remove the bills from this import"**, then press **Undo import**. This removes its bills, and any customers or vendors it created that nothing else uses.

You **can't** undo it once a receipt, payment, adjustment, credit note, follow-up or promise has been recorded against one of its bills. The message says what is in the way. Undo is recorded in the Audit Log.

## Good to know
- Uploading the same file again is safe: bills already in the app show as *Already imported*.
- Bills without a bill number are matched by party, date and amount.
- Weekly re-imports don't yet update balances of bills already imported; record payments as receipts.
