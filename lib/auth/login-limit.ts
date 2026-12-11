/**
 * Login rate limiting (P1-T7a). Decisions are pure; storage is in lib/db/login-failures.ts.
 *
 * A sign-in is refused without checking the password when, in the last 15 minutes, there
 * were ≥ 5 failures for that email or ≥ 20 failures from that IP. A successful sign-in clears
 * the email's failures. Emails and IPs are stored only as keyed hashes (HMAC-SHA256 with
 * NEXTAUTH_SECRET), so the table holds no readable personal data.
 */
import { createHmac } from "node:crypto";

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_EMAIL = 5;
export const MAX_FAILURES_PER_IP = 20;

export function isLoginBlocked(counts: { emailFailures: number; ipFailures: number }): boolean {
  return counts.emailFailures >= MAX_FAILURES_PER_EMAIL || counts.ipFailures >= MAX_FAILURES_PER_IP;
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
