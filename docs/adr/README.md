# Architecture Decision Records (ADRs)

This directory documents all significant architectural and technical choices for MSME CashFlow.

## Records
- **[template.md](template.md)**: Standard template for new ADRs.
- **[0000-tooling-dependencies.md](0000-tooling-dependencies.md)**: Adoption of Vitest, Zod, and Prettier.
- **[0001-tenancy-multitenant-architecture.md](0001-tenancy-multitenant-architecture.md)**: Multi-tenancy architecture, isolation strategy, and enforcement layers.
- **[0002-money-decimal-representation.md](0002-money-decimal-representation.md)**: Money Decimal representation, banking rounding standards, and P1-T2 migration roadmap.
- **[0003-overdue-is-computed.md](0003-overdue-is-computed.md)**: Overdue is computed from due date and India "today", never stored (implemented in P2-T3).
- 0004, 0006–0009: reserved by DEVELOPMENT_PLAN Part B2 (ledger, jobs, messaging, AI, compliance rules).
- **[0005-import-framework.md](0005-import-framework.md)**: imports as staged batches; commit once in one transaction; roll back by batch while unused; bill identity `externalRef`.
- **[0010-append-only-audit-log.md](0010-append-only-audit-log.md)**: Append-only audit log written in the same transaction; payment FKs `RESTRICT`.
- **[0011-session-lifetime-and-login-rate-limit.md](0011-session-lifetime-and-login-rate-limit.md)**: 7-day sessions, membership re-check every 5 minutes, Postgres-backed login rate limit.
- **[0012-receivables-ledger.md](0012-receivables-ledger.md)**: receipts, allocations, adjustments and credit notes; cached invoice balance kept in step by one service; write-off = PAID + adjustment.
