/**
 * Picks the organization membership a user signs in to.
 *
 * There is no fallback organization: a user with no membership cannot sign in.
 * With several memberships the oldest one wins, so the choice is deterministic
 * (an organization switcher is out of scope; see docs/BACKLOG.md).
 */
export interface MembershipLike {
  organizationId: string;
  role: string;
  createdAt: Date;
}

export type ActiveMembershipResult<M extends MembershipLike> =
  { ok: true; membership: M } | { ok: false; error: "NO_MEMBERSHIP" };

export function selectActiveMembership<M extends MembershipLike>(
  memberships: readonly M[] | null | undefined
): ActiveMembershipResult<M> {
  if (!memberships || memberships.length === 0) {
    return { ok: false, error: "NO_MEMBERSHIP" };
  }
  const oldest = [...memberships].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  return { ok: true, membership: oldest };
}
