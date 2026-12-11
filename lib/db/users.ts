import { cache } from "react";
import { prisma } from "@/lib/db/prisma";
import { isRole } from "@/lib/auth/permissions";
import type { AccountState } from "@/lib/auth/session-refresh";

/**
 * Looks up a user by email along with their organization memberships.
 * Used exclusively for authentication in NextAuth.
 */
export async function findUserWithMembershipsByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email },
    include: { memberships: true },
  });
}

/**
 * Display names of an organization's members, keyed by user id (audit page).
 * Only members of `organizationId` are returned.
 */
export async function findMemberNames(organizationId: string): Promise<Map<string, string>> {
  if (!organizationId) throw new Error("INVALID_TENANT_ID: organizationId is required");
  const members = await prisma.membership.findMany({
    where: { organizationId },
    select: { userId: true, user: { select: { name: true } } },
  });
  return new Map(members.map((m) => [m.userId, m.user.name]));
}

/**
 * What a session re-check needs (P1-T7a, P1-T7c): the user's role in the organization and their
 * password flags, or null if they are no longer a member.
 * Memoised per server request (React `cache`): a page that checks the session several times
 * queries once. Outside a request (tests, scripts) it simply runs each time.
 */
export const findSessionAccount = cache(
  async (userId: string, organizationId: string): Promise<AccountState | null> => {
    const m = await prisma.membership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: {
        role: true,
        user: { select: { mustChangePassword: true, passwordChangedAt: true } },
      },
    });
    if (!m || !isRole(m.role)) return null;
    return {
      role: m.role,
      mustChangePassword: m.user.mustChangePassword,
      passwordChangedAt: m.user.passwordChangedAt,
    };
  }
);

/** The signed-in user's own password hash (change-password form). */
export async function findPasswordHash(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
  return user?.password ?? null;
}

/**
 * Saves the user's own new password (P1-T7c): clears "must change password" and records the
 * time, which ends every other session within 5 minutes. Returns that time so the caller can
 * tell the user to sign in again.
 */
export async function setOwnPassword(userId: string, passwordHash: string, now: Date): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { password: passwordHash, mustChangePassword: false, passwordChangedAt: now },
  });
}

/** People in an organization, for the Team page. Only members of `organizationId`. */
export async function listTeam(organizationId: string) {
  if (!organizationId) throw new Error("INVALID_TENANT_ID: organizationId is required");
  return prisma.membership.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
    select: {
      userId: true,
      role: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
  });
}
