# Roles and access / भूमिकाएँ और पहुँच

Every person in your company signs in with their own account and has one **role**. The role decides which screens they see and what they can change. The server checks the role on every action, so hiding a menu item is not the only protection.

| Role | Who it's for | In short |
|---|---|---|
| **Owner / मालिक** | Business owner | Everything |
| **Accounts / लेखा** | Accountant, accounts staff | Everything operational |
| **Sales / बिक्री** | Sales team | Customers, invoices, payments received, follow-ups |
| **Collector / वसूली** | Field collection staff | Follow-up queue; can look up customers and invoices |
| **Viewer / केवल देखें** | Your CA or an advisor | Sees and downloads everything, changes nothing |

## What each role can do

| | Owner | Accounts | Sales | Collector | Viewer |
|---|:-:|:-:|:-:|:-:|:-:|
| Dashboard, Cash Flow, GST Insights | ✅ | ✅ | — | — | 👁 |
| See customers and invoices | ✅ | ✅ | ✅ | ✅ | 👁 |
| Add and edit customers; add invoices | ✅ | ✅ | ✅ | — | — |
| Record a payment received (receipt), incl. several invoices at once and advances | ✅ | ✅ | ✅ | — | — |
| See receipts and money on account | ✅ | ✅ | ✅ | ✅ | 👁 |
| Record TDS, discount, short payment, write-off, credit note | ✅ | ✅ | — | — | — |
| See the follow-up queue | ✅ | ✅ | ✅ | ✅ | 👁 |
| Log a follow-up or a promise to pay | ✅ | ✅ | ✅ | ✅ | — |
| See vendors, vendor bills, payables queue, expenses | ✅ | ✅ | — | — | 👁 |
| Add and edit vendors; add vendor bills, expenses; pay vendors | ✅ | ✅ | — | — | — |
| Download customers / invoices | ✅ | ✅ | ✅ | — | ✅ |
| Download the collection list | ✅ | ✅ | ✅ | ✅ | ✅ |
| Download vendors / vendor bills / expenses | ✅ | ✅ | — | — | ✅ |
| Cash today and commitments (see) / नकद | ✅ | ✅ | — | — | 👁 |
| Enter bank balances; add or change commitments (salary, rent, EMI, GST/TDS) | ✅ | ✅ | — | — | — |
| Import bills from Tally/Busy, undo an import / डेटा आयात | ✅ | ✅ | — | — | — |
| Audit log (who changed money records) / ऑडिट लॉग | ✅ | — | — | — | — |
| Team: add people, change roles, remove / टीम | ✅ | — | — | — | — |
| Change own password / अपना पासवर्ड बदलें | ✅ | ✅ | ✅ | ✅ | ✅ |

✅ = can see and change · 👁 = can only see · — = no access

## Good to know
- **Adding people / व्यक्ति जोड़ना (Owner only):** **Settings → Team → Add a person**: name, email, role and a temporary password (8+ characters). Send them the email and password yourself (e.g. WhatsApp). The first time they sign in, the app only shows **Change password** until they choose their own password (पहली बार साइन इन करने पर अपना पासवर्ड चुनना ज़रूरी है). If the email already has an account (e.g. your CA who works with other firms), they keep their own password; the confirmation message is the same either way. Changing your password signs you out on this device (sign in again with the new one) and on your other devices within about 5 minutes. The company always keeps at least one Owner, and you can't remove yourself. Every add, role change and removal appears in the Audit Log.
- **Audit log / ऑडिट लॉग (Owner only).** Every new invoice, vendor bill, expense and payment is recorded with who did it and when (India time). Payments also record the bill's balance before and after. Nobody, including the Owner, can edit or delete these records. Open it from the sidebar: **System → Audit Log**.
- **Home page depends on the role.** Owner, Accounts and Viewer open on the Dashboard; Sales and Collector open on Follow-ups.
- **"You don't have access to this page"** means your role doesn't include that section. Ask your owner.
- **Changing someone's role or removing them / भूमिका बदलना या हटाना** takes effect within **5 minutes**, even if they are signed in. A sign-in lasts up to **7 days**; after that they sign in again.
- **Wrong email or password / ग़लत ईमेल या पासवर्ड:** the message is the same for both: "Email or password is incorrect." This stops anyone from using the sign-in page to find out which emails have accounts.
- **Too many wrong passwords / बहुत ज़्यादा ग़लत पासवर्ड:** after 5 wrong attempts for one email (or 20 from one network) within 15 minutes, sign-in is paused for 15 minutes: "Too many failed sign-in attempts. Please wait 15 minutes and try again."
- **No company, no sign-in.** An account that isn't linked to any company sees "Your account isn't linked to a company yet. Ask your owner to invite you."
- **Until P2-T4, a Collector can see all customers and invoices** (names, phone numbers, amounts) and download the collection list. From P2-T4 they will see only the customers assigned to them.
- **Sales can record payments received.** This matches how the app worked before roles were enforced. If in your company only Accounts should mark bills as paid, tell us and we'll change it.
- **Coming later:** owners will invite people and change roles from Settings (P1-T7).

*Source of truth for developers: `lib/auth/permissions.ts` (tested by `tests/unit/permissions.test.ts`).*
