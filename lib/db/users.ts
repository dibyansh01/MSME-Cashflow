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

/** The user's current role in an organization, or null if they are no longer a member. */
export async function findMembershipRole(userId: string, organizationId: string) {
  return prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });
}
