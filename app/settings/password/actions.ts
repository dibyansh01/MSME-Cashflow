'use server'

import bcrypt from 'bcrypt'
import { z } from 'zod'
import { authorize } from '@/lib/auth/guard'
import { fitsBcrypt } from '@/lib/auth/team'
import { findPasswordHash, setOwnPassword } from '@/lib/db/users'
import { errorMeta, logger } from '@/lib/logger'

export type PasswordFormState = { error?: string; success?: boolean }

const Schema = z
  .object({
    current: z.string().min(1, 'Enter your current password'),
    next: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .refine(fitsBcrypt, 'Password is too long (72 bytes at most; some symbols count as 2–4)'),
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, { message: "The new passwords don't match", path: ['confirm'] })
  .refine((v) => v.next !== v.current, { message: 'Choose a password different from the current one', path: ['next'] })

export async function changePassword(_prev: PasswordFormState, formData: FormData): Promise<PasswordFormState> {
  const auth = await authorize('account:password')
  if (!auth.ok) return { error: auth.error }

  const parsed = Schema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0].message }

  try {
    const userId = auth.session.user.id
    const hash = await findPasswordHash(userId)
    if (!hash || !(await bcrypt.compare(parsed.data.current, hash))) {
      return { error: 'Your current password is not correct.' }
    }
    // Also clears "must change password" and ends this user's other sessions (P1-T7c).
    await setOwnPassword(userId, await bcrypt.hash(parsed.data.next, 10), new Date())
    logger.info('auth.password_changed')
    return { success: true }
  } catch (e) {
    logger.error('changePassword failed', errorMeta(e))
    return { error: 'Could not change the password. Please try again.' }
  }
}
