# BACKLOG.md — out-of-scope discoveries (one line each: [severity] description — found during <task>)

- ~~[medium] `addPayment` (`app/invoices/[id]/payment/actions.ts`) reads and validates the outstanding amount outside the transaction; two concurrent payments can overpay an invoice. Same pattern in vendor payments. Fix in P2-T2 (receipt flow) by validating inside the transaction with a row lock — found during plan review 2026-12-10~~ **Done in P1-T6** (bill row locked with `SELECT … FOR UPDATE`, amount validated inside the transaction; integration test races two payments)
- [low] 193 ESLint warnings, mostly `any` without a `// reason:` comment (AGENTS.md §2a); fix opportunistically in files each task touches — found during plan review 2026-12-10
- [low] 11 `console.log`/`console.error` calls in `app/` and `lib/` (incl. `lib/authOptions.ts`); replace with `lib/logger.ts` when touching those files — found during plan review 2026-12-10
- [medium] Add `tsx` as a devDependency (needs an ADR per AGENTS.md §12); `db:seed` and `prisma.config.ts` currently fetch it with `npx --yes tsx` — found during P1-T4b
- [medium] Organization switcher for users with several memberships (today the oldest membership is used) — found during P1-T4b
- [low] Every tenant-model query now runs as a short batch transaction (`set_config` + query); measure dashboard latency on 50k invoices in P6-T5 — found during P1-T4b
- [low] `User`, `Membership`, `Organization` have no RLS (needed by login before a tenant is known); revisit with P1-T7 invite flow — found during P1-T4b
- [medium] Drop the deprecated `User.role` column in a release after P1-T5 ships (migration + remove from schema) — found during P1-T5
- [medium] Validate server-action input with Zod (AGENTS.md §2a); actions still cast `formData.get(...) as string` — found during P1-T5
- [high] A role change or removal applies only at next sign-in, and sessions last NextAuth's default 30 days (role lives in the JWT). Before onboarding customers: shorten `session.maxAge` and/or re-read the membership in the `jwt` callback; do it with the invite flow in P1-T7 — found during P1-T5 cross-review
- [low] Pages that load data for a single record (`/invoices/[id]`, `/vendor-invoices/[id]`) show a generic error for unknown ids; add a not-found state — found during P1-T5
- [medium] COLLECTOR can view all customers/invoices and export the full collection list until row scoping lands in P2-T4 — found during P1-T5 cross-review
- [low] "New" pages read lookup data from another domain under their create permission (e.g. `/expenses/new` lists vendors under `expense:create`); safe with today's roles, revisit if a narrower role is added — found during P1-T5 cross-review
- [low] Authz guard test is regex-based (presence, not ordering); consider an AST check if more actions/routes are added — found during P1-T5 cross-review
- [low] Sidebar is empty for a moment while the session loads — found during P1-T5 cross-review
- [low] Audit log retention/archival policy (rows grow ~1–3 per money action); decide before a customer passes ~1M rows — found during P1-T6
- [medium] No way to reverse a payment; with payment FKs now `RESTRICT`, deleting a paid bill needs a reversal flow (audited `DELETE`/reversal entry) — fold into P2-T2 — found during P1-T6
