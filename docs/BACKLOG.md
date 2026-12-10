# BACKLOG.md — out-of-scope discoveries (one line each: [severity] description — found during <task>)

- [medium] `addPayment` (`app/invoices/[id]/payment/actions.ts`) reads and validates the outstanding amount outside the transaction; two concurrent payments can overpay an invoice. Same pattern in vendor payments. Fix in P2-T2 (receipt flow) by validating inside the transaction with a row lock — found during plan review 2026-12-10
- [low] 193 ESLint warnings, mostly `any` without a `// reason:` comment (AGENTS.md §2a); fix opportunistically in files each task touches — found during plan review 2026-12-10
- [low] 11 `console.log`/`console.error` calls in `app/` and `lib/` (incl. `lib/authOptions.ts`); replace with `lib/logger.ts` when touching those files — found during plan review 2026-12-10
- [medium] Add `tsx` as a devDependency (needs an ADR per AGENTS.md §12); `db:seed` and `prisma.config.ts` currently fetch it with `npx --yes tsx` — found during P1-T4b
- [medium] Organization switcher for users with several memberships (today the oldest membership is used) — found during P1-T4b
- [low] Every tenant-model query now runs as a short batch transaction (`set_config` + query); measure dashboard latency on 50k invoices in P6-T5 — found during P1-T4b
- [low] `User`, `Membership`, `Organization` have no RLS (needed by login before a tenant is known); revisit with P1-T7 invite flow — found during P1-T4b
- [medium] Drop the deprecated `User.role` column in a release after P1-T5 ships (migration + remove from schema) — found during P1-T5
- [medium] Validate server-action input with Zod (AGENTS.md §2a); actions still cast `formData.get(...) as string` — found during P1-T5
- [low] A role change applies only at next sign-in (role lives in the JWT). Re-read the membership on each request or shorten the session when the invite/role UI arrives in P1-T7 — found during P1-T5
- [low] Pages that load data for a single record (`/invoices/[id]`, `/vendor-invoices/[id]`) show a generic error for unknown ids; add a not-found state — found during P1-T5
