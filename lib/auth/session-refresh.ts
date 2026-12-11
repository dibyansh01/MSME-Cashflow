/**
 * Keeps a signed-in session in step with the database (P1-T7a). Sessions last 7 days, but
 * the user's membership is re-read at most every 5 minutes: a removed user loses access and a
 * changed role applies within 5 minutes, not at the next sign-in. Pure decisions; the
 * NextAuth jwt callback does the lookup.
 */
import type { Role } from "@/lib/auth/permissions";

export const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60;
export const ROLE_RECHECK_MS = 5 * 60 * 1000;

export type SessionState = {
  role: Role;
  organizationId?: string;
  checkedAt?: number;
  revoked?: boolean;
};

export function needsRecheck(state: SessionState, now: number): boolean {
  if (state.revoked || !state.organizationId) return false;
  return state.checkedAt === undefined || now - state.checkedAt >= ROLE_RECHECK_MS;
}

/** New session state after re-reading the membership (null = removed from the organization). */
export function applyMembership(
  state: SessionState,
  membership: { role: Role } | null,
  now: number
): SessionState {
  if (!membership) {
    return { role: state.role, organizationId: undefined, checkedAt: now, revoked: true };
  }
  return { ...state, role: membership.role, checkedAt: now };
}
