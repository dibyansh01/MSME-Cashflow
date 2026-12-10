# Roles and access / भूमिकाएँ और पहुँच

Every person in your company signs in with their own account and has one **role**. The role decides which screens they see and what they can change. The server checks the role on every action, so hiding a menu item is not the only protection.

| Role | Who it's for | In short |
|---|---|---|
| **Owner / मालिक** | Business owner | Everything |
| **Accounts / लेखा** | Accountant, accounts staff | Everything operational |
| **Sales / बिक्री** | Sales team | Customers, invoices, payments received, follow-ups |
| **Collector / वसूली** | Field collection staff | Follow-up queue only |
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

✅ = can see and change · 👁 = can only see · — = no access

## Good to know
- **Home page depends on the role.** Owner, Accounts and Viewer open on the Dashboard; Sales and Collector open on Follow-ups.
- **"You don't have access to this page"** means your role doesn't include that section. Ask your owner.
- **Changing someone's role** takes effect the next time they sign in.
- **No company, no sign-in.** An account that isn't linked to any company sees "Your account isn't linked to a company yet. Ask your owner to invite you."
- **Coming later:** Collectors will see only the customers assigned to them (P2-T4). Owners will invite people and change roles from Settings (P1-T7).

*Source of truth for developers: `lib/auth/permissions.ts` (tested by `tests/unit/permissions.test.ts`).*
