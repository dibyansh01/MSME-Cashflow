# 0011. Session lifetime, membership re-check and login rate limiting

- **Date:** 2026-12-11
- **Status:** Accepted (owner approved the P1-T7 plan on 2026-12-11)
- **Task:** P1-T7a

## Context
Sessions are NextAuth JWTs carrying the role and organization. Before this change they lasted NextAuth's default 30 days and were never re-checked, so removing a user or lowering their role took effect only at their next sign-in (BACKLOG high item from the P1-T5 review). Sign-in had no limit on password guessing.

## Decision
- **7-day sessions** (`session.maxAge`).
- **Membership re-check every 5 minutes** in the `jwt` callback (`lib/auth/session-refresh.ts`): one indexed lookup of `Membership (organizationId, userId)`. A role change is applied; a missing membership marks the token revoked and the session gets no organization, so every existing guard treats it as signed out. If the database can't be reached, the token is kept and re-checked on the next request (the data calls would fail anyway).
- **Login rate limit** in the credentials `authorize` (`lib/auth/login-limit.ts`): refuse before checking the password when, in the last 15 minutes, there are ≥ 5 failures for the email or ≥ 20 from the IP (first `X-Forwarded-For` address). Success clears the email's failures. Failures (unknown email or wrong password) are stored in Postgres table `LoginFailure` as HMAC-SHA256 hashes keyed with `NEXTAUTH_SECRET`; rows older than a day are deleted on each new failure.

### Alternatives considered
- *Database sessions (NextAuth adapter):* instant revocation, but a DB read on every request and a larger auth change. The 5-minute window is acceptable for an owner-run firm.
- *In-memory rate limit:* doesn't work on serverless (Vercel instances don't share memory).
- *Redis / Upstash / Vercel KV:* new paid service and dependency; Postgres is enough at this scale.
- *CAPTCHA:* friction for owners on phones; revisit if abuse appears.

### Footprint & maintenance
No new dependencies (`node:crypto`). One small table; at most a few thousand rows a day under attack, pruned daily.

## Consequences
- Removed users lose access within 5 minutes; role changes too.
- A shared office IP (many staff behind one router) could hit the 20-per-IP limit only with 20 wrong passwords in 15 minutes.
- Rotating `NEXTAUTH_SECRET` signs everyone out and resets failure counts.
- An attacker can lock a known email for 15 minutes at a time (accepted; the alternative is unlimited guessing).
