import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import { findUserWithMembershipsByEmail } from '@/lib/db/users'
import bcrypt from 'bcrypt'
import { selectActiveMembership } from '@/lib/auth/membership'
import { logger } from '@/lib/logger'
import type { JWT } from "next-auth/jwt"
import type { Session, User } from "next-auth"

const SIGN_IN_REASONS = new Set(['MISSING_CREDENTIALS', 'USER_NOT_FOUND', 'INVALID_PASSWORD', 'NO_MEMBERSHIP'])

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
             */
            async authorize(credentials) {
                try {
                    if (!credentials?.email || !credentials.password) {
                        throw new Error('MISSING_CREDENTIALS')
                    }

                    const user = await findUserWithMembershipsByEmail(credentials.email)

                    if (!user) {
                        throw new Error('USER_NOT_FOUND')
                    }

                    const isValid = await bcrypt.compare(
                        credentials.password,
                        user.password
                    )

                    if (!isValid) {
                        throw new Error('INVALID_PASSWORD')
                    }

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
                    }
                } catch (err) {
                    // Log the reason code only; never the email or password.
                    // Log only known reason codes, so no other error text (which could hold input) is logged.
                    const reason = err instanceof Error && SIGN_IN_REASONS.has(err.message) ? err.message : 'UNEXPECTED'
                    logger.warn('auth.sign_in_rejected', { reason })
                    throw err // IMPORTANT: rethrow so NextAuth can pass error
                }
            }

        }),
    ],
    session: {
        strategy: 'jwt',

    },
    callbacks: {
        // Adds user ID, Role, and Organization ID to the JWT token
        async jwt({ token, user }: { token: JWT; user?: User }) {
            if (user) {
                token.id = user.id
                token.role = user.role
                token.organizationId = user.organizationId
            }
            return token
        },
        // Adds user ID, Role, and Organization ID to the session object
        async session({ session, token }: { session: Session; token: JWT }) {
            if (session.user) {
                session.user.id = token.id
                session.user.role = token.role
                session.user.organizationId = token.organizationId
            }
            return session
        },
    },
    pages: {
        signIn: '/login', // Custom login page
    },
}
