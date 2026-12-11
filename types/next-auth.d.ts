import type { DefaultSession } from "next-auth";
import type { Role } from "@/lib/auth/permissions";
import type { DefaultJWT } from "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      organizationId?: string;
      /** P1-T7c: still on an Owner-set temporary password. */
      mustChangePassword?: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    role: Role;
    organizationId?: string;
    mustChangePassword?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT extends DefaultJWT {
    id: string;
    role: Role;
    organizationId?: string;
    /** When the membership was last re-read (ms since epoch), P1-T7a. */
    checkedAt?: number;
    /** Set when the user was removed from the organization; the session then has no org. */
    revoked?: boolean;
    /** When this session signed in (ms), P1-T7c: a later password change ends it. */
    signedInAt?: number;
    /** P1-T7c: still on an Owner-set temporary password. */
    mustChangePassword?: boolean;
  }
}
