# Customers and vendors / ग्राहक और विक्रेता

**Add:** Customers → + New customer, or Vendors → + New vendor. **Edit:** the **Edit** link under the name in the list. Every add and edit is in the Audit Log (Owner).

## Customer details
- **GSTIN:** 15 characters, from their invoice or GST certificate. Spaces and small letters are fixed for you. A typo is usually caught, because the last character is a check character. The app checks the format only; it doesn't look the number up. Special registrations (e.g. UN bodies) are accepted too. If a real GSTIN is refused, leave the field empty and tell us.
- **Credit limit (₹):** the most they should owe at one time. It's shown for your follow-up; nothing is blocked.
- **Segment:** your own grouping (Distributor, Retail, Export…). Names you've used before are suggested.
- **Credit days:** days they get to pay after the invoice date.

## Customer page / ग्राहक का पेज
Click a customer's name in **Customers** to open their page:
- **Owes / बकाया:** total still owed on their invoices. It turns red with **Over credit limit** when it's more than the limit you set.
- **Overdue / देय तिथि पार:** the part that is past its due date.
- **On account / अग्रिम:** money they paid that isn't applied to an invoice yet. Apply it from the receipt.
- **Net / शुद्ध बकाया:** owes minus on account. A negative net means they have paid ahead.
- **Risk / जोखिम:** High, Medium or Low, with broken promises shown as "2 of 5" (see [Promises](promises.md)).
- **How they pay / भुगतान का तरीका:** when they usually pay compared with the due date ("10 days late"), the slow case (about 1 in 5 invoices is paid later than this), whether they are paying slower or faster lately, and promises kept. It uses their fully paid invoices of the last 12 months; with fewer than 3, it uses all customers of the same segment or all your customers, or else an assumption (15 days late), and says so. Promises counted here are logged promises of the last 6 months. The [cash forecast](forecast.md) uses these numbers to guess when money comes in.
- **Lists:** unpaid invoices (oldest due first), promises, and the last 10 receipts.
- **Buttons:** Record receipt, Log a promise, and Edit, if your role allows them.

The customer list also shows **Owes** for each customer, plus the amount on account when there is one.

## Vendor details
- **GSTIN:** as above.
- **MSME details / एमएसएमई जानकारी:** Udyam number and category (Micro / Small / Medium / not MSME) as printed on the vendor's Udyam certificate; whether you have a **written agreement** on payment terms, and the **payment days** in it (only with a written agreement).
- These are recorded for later. The app doesn't yet work out any legal payment deadline from them; that waits for your CA to confirm the rules.
