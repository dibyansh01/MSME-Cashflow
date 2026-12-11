import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import { findSessionAccount, findUserWithMembershipsByEmail } from '@/lib/db/users'
import { clearFailures, countRecentFailures, recordFailure } from '@/lib/db/login-failures'
import { clientIp, isLoginBlocked, loginKey } from '@/lib/auth/login-limit'
import { applyAccount, needsRecheck, SESSION_MAX_AGE_S } from '@/lib/auth/session-refresh'
import { env } from '@/lib/env'
import bcrypt from 'bcrypt'
import { randomUUID } from 'node:crypto'
import { selectActiveMembership } from '@/lib/auth/membership'
import { errorMeta, logger } from '@/lib/logger'
import type { JWT } from "next-auth/jwt"
import type { Session, User } from "next-auth"

// Real bcrypt hash (same cost as stored passwords) of a random value nobody knows, made once per
// server start; unknown emails are compared against it so they take as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync(randomUUID(), 10)

const SIGN_IN_REASONS = new Set(['MISSING_CREDENTIALS', 'USER_NOT_FOUND', 'INVALID_PASSWORD', 'NO_MEMBERSHIP', 'TOO_MANY_ATTEMPTS'])

export const authOptions: NextAuthOptions = {
    providers: [
        CredentialsProvider({
            name: 'Credentials',
            credentials: {
                email: { label: 'Email', type: 'text' },
                password: { label: 'Password', type: 'password' },
            },
            /**
             * Authorizes the user based on provided credentials.
             * 1. Checks if email and password are provided.
             * 2. Finds user by email in the database.
             * 3. Compares provided password with stored hash.
             * 4. Returns user object if successful.
             * Rate limited (P1-T7a): every attempt is first recorded as a failure, then counted,
             * so parallel guesses can't all slip under the limit; a correct password clears it.
             */
            async authorize(credentials, req) {
                try {
                    if (!credentials?.email || !credentials.password) {
                        throw new Error('MISSING_CREDENTIALS')
                    }

                    const secret = env.NEXTAUTH_SECRET
                    const emailHash = loginKey('email', credentials.email, secret)
                    const ip = clientIp(req?.headers)
                    const ipHash = ip ? loginKey('ip', ip, secret) : null
                    await recordFailure(emailHash, ipHash)
                    if (isLoginBlocked(await countRecentFailures(emailHash, ipHash))) {
                        throw new Error('TOO_MANY_ATTEMPTS')
                    }

                    const user = await findUserWithMembershipsByEmail(credentials.email)

                    if (!user) {
                        // Same bcrypt work as a real check, so response time doesn't reveal
                        // which emails have accounts (P1-T7c).
                        await bcrypt.compare(credentials.password, DUMMY_HASH)
                        throw new Error('USER_NOT_FOUND')
                    }

                    const isValid = await bcrypt.compare(
                        credentials.password,
                        user.password
                    )

                    if (!isValid) {
                        throw new Error('INVALID_PASSWORD')
                    }
                    await clearFailures(emailHash)

                    // No fallback organization: a user must belong to one to sign in.
                    const active = selectActiveMembership(user.memberships)
                    if (!active.ok) {
                        throw new Error(active.error)
                    }
                    const { organizationId, role } = active.membership

                    return {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        role,
                        organizationId,
                        mustChangePassword: user.mustChangePassword,
                    }
                } catch (err) {
                    // Log the reason code only; never the email or password.
                    // Log only known reason codes, so no other error text (which could hold input) is logged.
                    const reason = err instanceof Error && SIGN_IN_REASONS.has(err.message) ? err.message : 'UNEXPECTED'
                    logger.warn('auth.sign_in_rejected', { reason })
                    if (reason === 'UNEXPECTED') logger.error('auth.sign_in_error', errorMeta(err))
                    // NextAuth puts the message in the redirect URL: only known codes go out.
                    // Unknown email and wrong password leave as one code (P1-T7c), so the
                    // response can't be used to find out which emails have accounts.
                    throw new Error(
                        reason === 'USER_NOT_FOUND' || reason === 'INVALID_PASSWORD'
                            ? 'INVALID_CREDENTIALS'
                            : reason
                    )
                }
            }

        }),
    ],
    session: {
        strategy: 'jwt',
        maxAge: SESSION_MAX_AGE_S, // 7 days (was NextAuth's default 30)
    },
    callbacks: {
        // Adds user ID, Role, and Organization ID to the JWT token
        // and re-reads the membership every 5 minutes (P1-T7a): removal or a role change
        // applies within 5 minutes instead of at the next sign-in. The same re-check ends
        // sessions signed in before a password change and refreshes "must change password" (P1-T7c).
        async jwt({ token, user }: { token: JWT; user?: User }) {
            const now = Date.now()
            if (user) {
                token.id = user.id
                token.role = user.role
                token.organizationId = user.organizationId
                token.checkedAt = now
                token.signedInAt = now
                token.revoked = false
                token.mustChangePassword = user.mustChangePassword === true
                return token
            }
            if (needsRecheck(token, now)) {
                try {
                    const account = await findSessionAccount(token.id, token.organizationId!)
                    Object.assign(token, applyAccount(token, account, now))
                    if (token.revoked) logger.info('auth.session_revoked')
                } catch (e) {
                    // Database unreachable: keep the session; it is re-checked on the next request.
                    logger.error('auth.membership_recheck_failed', errorMeta(e))
                }
            }
            return token
        },
        // Adds user ID, Role, and Organization ID to the session object
        async session({ session, token }: { session: Session; token: JWT }) {
            if (session.user) {
                session.user.id = token.id
                session.user.role = token.role
                // A revoked session has no organization, so every guard treats it as signed out.
                session.user.organizationId = token.revoked ? undefined : token.organizationId
                session.user.mustChangePassword = token.mustChangePassword === true
            }
            return session
        },
    },
    pages: {
        signIn: '/login', // Custom login page
    },
}
