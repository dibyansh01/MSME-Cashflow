import { cache } from "react";
import { prisma } from "@/lib/db/prisma";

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
 * The user's current role in an organization, or null if they are no longer a member.
 * Memoised per server request (React `cache`): a page that checks the session several times
 * queries once. Outside a request (tests, scripts) it simply runs each time.
 */
export const findMembershipRole = cache(async (userId: string, organizationId: string) =>
  prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  })
);

/** The signed-in user's own password hash (change-password form). */
export async function findPasswordHash(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
  return user?.password ?? null;
}

export async function setPasswordHash(userId: string, passwordHash: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { password: passwordHash } });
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
