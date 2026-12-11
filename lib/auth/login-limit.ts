/**
 * Login rate limiting (P1-T7a). Decisions are pure; storage is in lib/db/login-failures.ts.
 *
 * Each attempt is recorded as a failure *before* the password is checked, then the recent
 * failures (including this one) are counted: more than 5 for the email or more than 20 from
 * the IP in 15 minutes → refused without checking the password. Recording first means
 * parallel guesses can't all pass the check. A correct password clears the email's failures.
 * IP = first X-Forwarded-For entry, which Vercel sets; behind other proxies it can be spoofed
 * (the per-email limit still holds). Emails and IPs are stored only as keyed hashes (HMAC-SHA256 with
 * NEXTAUTH_SECRET), so the table holds no readable personal data.
 */
import { createHmac } from "node:crypto";

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_EMAIL = 5;
export const MAX_FAILURES_PER_IP = 20;

/** Counts include the attempt being made: the 6th attempt for an email is the first refused. */
export function isLoginBlocked(counts: { emailFailures: number; ipFailures: number }): boolean {
  return counts.emailFailures > MAX_FAILURES_PER_EMAIL || counts.ipFailures > MAX_FAILURES_PER_IP;
}

/** Keyed hash of an email or IP. Emails are compared case-insensitively. */
export function loginKey(kind: "email" | "ip", value: string, secret: string): string {
  return createHmac("sha256", secret).update(`${kind}:${value.trim().toLowerCase()}`).digest("hex");
}

/** First address in X-Forwarded-For (set by Vercel), else null. */
export function clientIp(
  headers: Record<string, string | string[] | undefined> | undefined
): string | null {
  const raw = headers?.["x-forwarded-for"];
  const first = (Array.isArray(raw) ? raw[0] : raw)?.split(",")[0]?.trim();
  return first ? first : null;
}
