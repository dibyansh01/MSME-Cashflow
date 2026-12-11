# Promises to pay / भुगतान के वादे

**Where:** sidebar → **Promises**. Anyone who can log follow-ups can log promises (Owner, Accounts, Sales, Collector). The Viewer can see them.

## Log a promise
- **From a follow-up:** on an invoice → Add follow-up → outcome **Promised to Pay** → enter the **amount** and the **date** they promised. The follow-up and the promise are saved together.
- **Directly:** Promises → **+ Log a promise** → customer → amount, promised date, the date it was made (today by default), optionally the invoice, and who follows it up.

## Kept, broken, open
The app works it out from receipts. You never mark it yourself.
- **Kept / निभाया:** that much was received between the day the promise was made and the promised date.
- **Broken / टूटा:** the date has passed and not all of it came in time. "Received in time" shows how much did.
- **Open / बाकी:** the date is today or later.

Any payment from the customer counts, even if the promise named one invoice. One payment is never counted for two promises: the promise due first is filled first.

**Customer risk:** a customer who owes money is marked **High risk** on the dashboard if they have broken 2 or more promises and broke at least half of the promises decided in the last 6 months. The dashboard shows it as "2 of 5", meaning 2 broken out of 5 decided.

The list shows the last 90 days plus everything still open. Each promise is in the Audit Log.
