/**
 * Server-side authorization (P1-T5). Every server action, route handler and page
 * calls one of these before touching data; tests/unit/authz-guard.test.ts fails the
 * build if one doesn't.
 */
import { redirect } from "next/navigation";
import { getServerSession, type Session } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { getTenantClient } from "@/lib/db/tenant";
import { logger } from "@/lib/logger";
import { can, DENIED_MESSAGE, type Permission, type Role } from "@/lib/auth/permissions";

export const SESSION_EXPIRED_MESSAGE = "Your session has ended. Please sign in again.";
export const MUST_CHANGE_PASSWORD_MESSAGE =
  "Choose your own password first (Settings → Change password).";
/** Where a user on a temporary password is sent (P1-T7c). */
export const CHANGE_PASSWORD_PATH = "/settings/password";

export type Authorized = {
  ok: true;
  orgId: string;
  role: Role;
  session: Session;
  db: ReturnType<typeof getTenantClient>;
};

export type Denied = {
  ok: false;
  status: 401 | 403;
  error: string;
  /** Set when the only thing the user may do is change their temporary password (P1-T7c). */
  mustChangePassword?: true;
};

/**
 * Checks the signed-in user's role for `permission` and returns a tenant-scoped
 * client on success. Never throws for auth failures: callers return the typed error.
 */
export async function authorize(permission: Permission): Promise<Authorized | Denied> {
  const session = await getServerSession(authOptions);
  const orgId = session?.user?.organizationId;
  if (!session || !orgId) {
    return { ok: false, status: 401, error: SESSION_EXPIRED_MESSAGE };
  }
  const role = session.user.role;
  // P1-T7c: an account on an Owner-set temporary password may only change it.
  if (session.user.mustChangePassword && permission !== "account:password") {
    return {
      ok: false,
      status: 403,
      error: MUST_CHANGE_PASSWORD_MESSAGE,
      mustChangePassword: true,
    };
  }
  if (!can(role, permission)) {
    logger.warn("authz.denied", { permission, role });
    return { ok: false, status: 403, error: DENIED_MESSAGE };
  }
  return { ok: true, orgId, role: role as Role, session, db: getTenantClient(orgId) };
}

/**
 * For Server Component pages: signed-out users go to /login, users without the
 * permission go to /no-access, users on a temporary password go to Change password (P1-T7c).
 * Returns the same context as `authorize()`.
 */
export async function requirePagePermission(permission: Permission): Promise<Authorized> {
  const result = await authorize(permission);
  if (!result.ok) {
    redirect(
      result.status === 401
        ? "/login"
        : result.mustChangePassword
          ? CHANGE_PASSWORD_PATH
          : "/no-access"
    );
  }
  return result;
}
