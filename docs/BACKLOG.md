# BACKLOG.md — out-of-scope discoveries (one line each: [severity] description — found during <task>)

- [medium] `addPayment` (`app/invoices/[id]/payment/actions.ts`) reads and validates the outstanding amount outside the transaction; two concurrent payments can overpay an invoice. Same pattern in vendor payments. Fix in P2-T2 (receipt flow) by validating inside the transaction with a row lock — found during plan review 2026-12-10
- [low] 193 ESLint warnings, mostly `any` without a `// reason:` comment (AGENTS.md §2a); fix opportunistically in files each task touches — found during plan review 2026-12-10
- [low] 11 `console.log`/`console.error` calls in `app/` and `lib/` (incl. `lib/authOptions.ts`); replace with `lib/logger.ts` when touching those files — found during plan review 2026-12-10
