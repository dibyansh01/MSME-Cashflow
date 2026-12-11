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
| Add customers and invoices | ✅ | ✅ | ✅ | — | — |
| Record a payment received (receipt) | ✅ | ✅ | ✅ | — | — |
| See the follow-up queue | ✅ | ✅ | ✅ | ✅ | 👁 |
| Log a follow-up | ✅ | ✅ | ✅ | ✅ | — |
| See vendors, vendor bills, payables queue, expenses | ✅ | ✅ | — | — | 👁 |
| Add vendors, vendor bills, expenses; pay vendors | ✅ | ✅ | — | — | — |
| Download customers / invoices | ✅ | ✅ | ✅ | — | ✅ |
| Download the collection list | ✅ | ✅ | ✅ | ✅ | ✅ |
| Download vendors / vendor bills / expenses | ✅ | ✅ | — | — | ✅ |
| Audit log (who changed money records) / ऑडिट लॉग | ✅ | — | — | — | — |

✅ = can see and change · 👁 = can only see · — = no access

## Good to know
- **Audit log / ऑडिट लॉग (Owner only).** Every new invoice, vendor bill, expense and payment is recorded with who did it and when (India time). Payments also record the bill's balance before and after. Nobody, including the Owner, can edit or delete these records. Open it from the sidebar: **System → Audit Log**.
- **Home page depends on the role.** Owner, Accounts and Viewer open on the Dashboard; Sales and Collector open on Follow-ups.
- **"You don't have access to this page"** means your role doesn't include that section. Ask your owner.
- **Changing someone's role** takes effect the next time they sign in. Today a sign-in lasts up to 30 days, so to cut someone off immediately, also change their password. Faster role changes come with the invite flow (P1-T7).
- **No company, no sign-in.** An account that isn't linked to any company sees "Your account isn't linked to a company yet. Ask your owner to invite you."
- **Until P2-T4, a Collector can see all customers and invoices** (names, phone numbers, amounts) and download the collection list. From P2-T4 they will see only the customers assigned to them.
- **Sales can record payments received.** This matches how the app worked before roles were enforced. If in your company only Accounts should mark bills as paid, tell us and we'll change it.
- **Coming later:** owners will invite people and change roles from Settings (P1-T7).

*Source of truth for developers: `lib/auth/permissions.ts` (tested by `tests/unit/permissions.test.ts`).*
