/**
 * Keeps a signed-in session in step with the database (P1-T7a, P1-T7c). Sessions last 7 days,
 * but the user's membership and account flags are re-read at most every 5 minutes:
 * - a removed user loses access and a changed role applies within 5 minutes;
 * - a password change ends every session signed in before it (P1-T7c);
 * - "must change password" follows the account (P1-T7c).
 * Pure decisions; the NextAuth jwt callback does the lookup.
 */
import type { Role } from "@/lib/auth/permissions";

export const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60;
export const ROLE_RECHECK_MS = 5 * 60 * 1000;
/**
 * Allowance for clock differences between servers (P1-T7c): the sign-in time and the password
 * change time can come from different machines. A session that signed in less than this
 * before the change is kept, so a quick sign-in with the new password is never ended.
 */
export const CLOCK_SKEW_MS = 5 * 1000;

export type SessionState = {
  role: Role;
  organizationId?: string;
  checkedAt?: number;
  revoked?: boolean;
  /** When this session signed in (ms). Missing on sessions from before P1-T7c. */
  signedInAt?: number;
  /** The account still has an Owner-set temporary password. */
  mustChangePassword?: boolean;
};

/** What the re-check reads: the membership's role plus the user's password flags. */
export type AccountState = {
  role: Role;
  mustChangePassword: boolean;
  passwordChangedAt: Date | null;
};

export function needsRecheck(state: SessionState, now: number): boolean {
  if (state.revoked || !state.organizationId) return false;
  return state.checkedAt === undefined || now - state.checkedAt >= ROLE_RECHECK_MS;
}

/**
 * True if the password changed after this session signed in (allowing CLOCK_SKEW_MS). A session
 * with no sign-in time (older than P1-T7c) counts as signed in before any change.
 */
export function signedInBeforePasswordChange(
  signedInAt: number | undefined,
  passwordChangedAt: Date | null
): boolean {
  if (!passwordChangedAt) return false;
  return (signedInAt ?? 0) < passwordChangedAt.getTime() - CLOCK_SKEW_MS;
}

/** New session state after the re-check (null = removed from the organization). */
export function applyAccount(
  state: SessionState,
  account: AccountState | null,
  now: number
): SessionState {
  if (!account || signedInBeforePasswordChange(state.signedInAt, account.passwordChangedAt)) {
    return { role: state.role, organizationId: undefined, checkedAt: now, revoked: true };
  }
  return {
    ...state,
    role: account.role,
    mustChangePassword: account.mustChangePassword,
    checkedAt: now,
  };
}
