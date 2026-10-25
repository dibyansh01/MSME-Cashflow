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
