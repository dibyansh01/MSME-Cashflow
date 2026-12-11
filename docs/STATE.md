# STATE.md — shared memory between conversations
*Updated by `/end-of-day`. Read at the start of every conversation.*

- **Current phase / task:** Phase 1 → 2 boundary. All non-gated work done; next tasks need the owner's OK
- **Done:** Phase 0 complete (P0-T1..P0-T5); P1-T1 canonical money helpers & ADR 0002 (merged); P1-T2 Decimal migration (merged into dev); P1-T3 Tenancy foundation & ADR 0001 (merged 2026-10-22); P1-T4 Tenant data access & cross-tenant tests (merged 2026-10-25); P1-T4b Tenancy hardening (merged into dev 2026-12-10); P1-T5 Permissions (merged into dev 2026-12-10); P1-T6 Audit log (merged into dev 2026-12-11); PX-T1 pilot script (merged into dev 2026-12-11); P2-T1 domain layer, P2-T3 part 1 (2026-12-11)
- **In progress (branch):** —
- **Blocked / waiting on me:** Supabase production setup for P1-T4b (runbook) before next production deploy; switch local `.env` to two URLs; collect 5 real Tally/Busy exports (then run `npm run pilot:plan`, see tools/pilot/README.md); CA review of compliance-rules.md; book customer conversations (H1)
- **Decisions made:** ADR 0000 (Vitest, Zod, Prettier); ADR 0001 (Two-tier tenancy: Prisma Client Extension + PostgreSQL RLS); ADR 0002 (Prisma.Decimal money representation, banking rounding, zero-loss allocation, P1-T2 migration roadmap); ADR 0003 (overdue computed, never stored; implement in P2-T3); ADR 0010 (append-only audit log, payment FKs RESTRICT); 2026-12-10 plan revisions A–F (DEVELOPMENT_PLAN Part H1)
- **Open questions:** (1) Should SALES keep `receipt:record`? (2) Approve P1-T7 plan (session 7 days + role re-check every 5 min; DB-backed login rate limit = new table; invites = Owner sets a temporary password, no email service). (3) OK to start Phase 2 migrations (P2-T3 part 2, P2-T2, P2-T4, P2-T5)?
- **Next 3 tasks (each needs owner OK):** P1-T7 slice (session length + membership re-check, login rate-limit, Owner invites users — auth change) → P2-T3 part 2 (status enum without OVERDUE — migration) → P2-T2 ledger (receipts/allocations — migration, money)

