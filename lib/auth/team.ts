/**
 * Team management rules (P1-T7b). Pure: the Owner adds people, changes roles and removes
 * people; the company must always keep at least one Owner, and nobody removes themselves.
 */
import type { Role } from "@/lib/auth/permissions";

export type Member = { userId: string; role: Role };

export type TeamError = "LAST_OWNER" | "SELF_REMOVE" | "NOT_A_MEMBER" | "ALREADY_A_MEMBER";

export const TEAM_ERROR_MESSAGES: Record<TeamError, string> = {
  LAST_OWNER: "The company needs at least one Owner. Make someone else Owner first.",
  SELF_REMOVE: "You can't remove yourself. Ask another Owner to do it.",
  NOT_A_MEMBER: "This person is no longer in your team. Refresh the page.",
  ALREADY_A_MEMBER: "This person is already in your team.",
};

const owners = (members: readonly Member[]) => members.filter((m) => m.role === "OWNER").length;

export function checkRoleChange(
  members: readonly Member[],
  userId: string,
  newRole: Role
): { ok: true } | { ok: false; error: TeamError } {
  const target = members.find((m) => m.userId === userId);
  if (!target) return { ok: false, error: "NOT_A_MEMBER" };
  if (target.role === "OWNER" && newRole !== "OWNER" && owners(members) === 1) {
    return { ok: false, error: "LAST_OWNER" };
  }
  return { ok: true };
}

export function checkRemoval(
  members: readonly Member[],
  userId: string,
  actorId: string
): { ok: true } | { ok: false; error: TeamError } {
  if (userId === actorId) return { ok: false, error: "SELF_REMOVE" };
  const target = members.find((m) => m.userId === userId);
  if (!target) return { ok: false, error: "NOT_A_MEMBER" };
  if (target.role === "OWNER" && owners(members) === 1) return { ok: false, error: "LAST_OWNER" };
  return { ok: true };
}

export function checkAdd(
  members: readonly Member[],
  existingUserId: string | null
): { ok: true } | { ok: false; error: TeamError } {
  if (existingUserId && members.some((m) => m.userId === existingUserId)) {
    return { ok: false, error: "ALREADY_A_MEMBER" };
  }
  return { ok: true };
}

/** bcrypt only uses the first 72 bytes; longer passwords would be silently cut. */
export const BCRYPT_MAX_BYTES = 72;
export function fitsBcrypt(password: string): boolean {
  return new TextEncoder().encode(password).length <= BCRYPT_MAX_BYTES;
}
