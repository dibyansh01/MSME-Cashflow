/**
 * Storage for login rate limiting (P1-T7a). Not tenant data: used before sign-in, so it
 * uses the base client (the table has no organizationId and no RLS).
 */
import { prisma } from "@/lib/db/prisma";
import { LOGIN_WINDOW_MS } from "@/lib/auth/login-limit";

const KEEP_MS = 24 * 60 * 60 * 1000;

export async function countRecentFailures(
  emailHash: string,
  ipHash: string | null,
  now: Date = new Date()
): Promise<{ emailFailures: number; ipFailures: number }> {
  const since = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const [emailFailures, ipFailures] = await Promise.all([
    prisma.loginFailure.count({ where: { emailHash, createdAt: { gte: since } } }),
    ipHash ? prisma.loginFailure.count({ where: { ipHash, createdAt: { gte: since } } }) : 0,
  ]);
  return { emailFailures, ipFailures };
}

/** Records one failure and deletes failures older than a day. */
export async function recordFailure(emailHash: string, ipHash: string | null, now: Date = new Date()) {
  await prisma.$transaction([
    prisma.loginFailure.create({ data: { emailHash, ipHash, createdAt: now } }),
    prisma.loginFailure.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_MS) } } }),
  ]);
}

export async function clearFailures(emailHash: string) {
  await prisma.loginFailure.deleteMany({ where: { emailHash } });
}
