# 0011. Session lifetime, membership re-check and login rate limiting

- **Date:** 2026-12-11
- **Status:** Accepted (owner approved the P1-T7 plan on 2026-12-11)
- **Task:** P1-T7a

## Context
Sessions are NextAuth JWTs carrying the role and organization. Before this change they lasted NextAuth's default 30 days and were never re-checked, so removing a user or lowering their role took effect only at their next sign-in (BACKLOG high item from the P1-T5 review). Sign-in had no limit on password guessing.

## Decision
- **7-day sessions** (`session.maxAge`).
- **Membership re-check every 5 minutes** in the `jwt` callback (`lib/auth/session-refresh.ts`): an indexed lookup of `Membership (organizationId, userId)`. Server Components can't rewrite the session cookie, so once a token is over 5 minutes old the lookup repeats on each request (memoised per request with React `cache`) until the browser refreshes the cookie via `/api/auth/session` (page load or window focus). One primary-key read per request is acceptable at this scale. A role change is applied; a missing membership marks the token revoked and the session gets no organization, so every existing guard treats it as signed out. If the database can't be reached, the token is kept and re-checked on the next request (the data calls would fail anyway).
- **Login rate limit** in the credentials `authorize` (`lib/auth/login-limit.ts`): every attempt is **recorded as a failure first**, then counted; if the email has more than 5 (or the IP more than 20) in the last 15 minutes, it is refused without checking the password. Recording first closes the check-then-act race (parallel guesses can't all pass; integration-tested with 10 in parallel). A correct password clears the email's failures. IP = first `X-Forwarded-For` address, which Vercel sets; behind a proxy that appends to that header it can be spoofed — the per-email limit still holds, the per-IP limit doesn't.
- Unknown errors inside `authorize` reach the browser only as `UNEXPECTED` (NextAuth puts the error message in the redirect URL). Failures (unknown email or wrong password) are stored in Postgres table `LoginFailure` as HMAC-SHA256 hashes keyed with `NEXTAUTH_SECRET`; rows older than a day are deleted on each new failure.

### Alternatives considered
- *Database sessions (NextAuth adapter):* instant revocation, but a DB read on every request and a larger auth change. The 5-minute window is acceptable for an owner-run firm.
- *In-memory rate limit:* doesn't work on serverless (Vercel instances don't share memory).
- *Redis / Upstash / Vercel KV:* new paid service and dependency; Postgres is enough at this scale.
- *CAPTCHA:* friction for owners on phones; revisit if abuse appears.

### Footprint & maintenance
No new dependencies (`node:crypto`). One small table; at most a few thousand rows a day under attack, pruned daily.

## Consequences
- A revoked session stays signed out even if the person is added back; they sign in again.
- ~~Changing a password does not end other sessions.~~ Fixed in P1-T7c: `User.passwordChangedAt` is checked in the 5-minute re-check; sessions signed in before the change end at their next re-check (about 5 minutes; 5 s allowance for server clock differences; if the database is unreachable the session is kept until a re-check succeeds). The device where the password was changed is signed out at once and signs in again.
- P1-T7c: an account created by an Owner has `mustChangePassword`; until the person chooses their own password, every page and action except Change password is refused (`authorize()`), and pages redirect to `/settings/password`.
- P1-T7c: sign-in shows one message for an unknown email and a wrong password ("Email or password is incorrect."); an unknown email does the same bcrypt work as a wrong password, so timing doesn't reveal it either.
- Removed users lose access within 5 minutes; role changes too.
- A shared office IP (many staff behind one router) could hit the 20-per-IP limit only with 20 wrong passwords in 15 minutes.
- Rotating `NEXTAUTH_SECRET` signs everyone out and resets failure counts.
- An attacker can lock a known email for 15 minutes at a time (accepted; the alternative is unlimited guessing).
