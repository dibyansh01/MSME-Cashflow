'use server'

import bcrypt from 'bcrypt'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { authorize } from '@/lib/auth/guard'
import { ROLES, type Role } from '@/lib/auth/permissions'
import {
  checkAdd,
  checkRemoval,
  checkRoleChange,
  TEAM_ERROR_MESSAGES,
  fitsBcrypt,
  type Member,
  type TeamError,
} from '@/lib/auth/team'
import { withTenantTransaction } from '@/lib/db/tenant'
import { writeAudit } from '@/lib/audit'
import { errorMeta, logger } from '@/lib/logger'

export type TeamFormState = { error?: string; success?: boolean; message?: string }

const AddSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  email: z.string().trim().email('Enter a valid email address').max(254),
  role: z.enum(ROLES),
  password: z
    .string()
    .min(8, 'Temporary password must be at least 8 characters')
    .refine(fitsBcrypt, 'Password is too long (72 bytes at most; some symbols count as 2–4)'),
})
const ChangeSchema = z.object({ userId: z.string().min(1), role: z.enum(ROLES) })
const RemoveSchema = z.object({ userId: z.string().min(1) })

class TeamRuleError extends Error {
  constructor(public code: TeamError) {
    super(code)
  }
}

// reason: tx is the tenant-extended transaction client; Membership/User are not tenant models,
// so every query here filters by organizationId explicitly.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any

/** Locks the organization's memberships (so two Owners can't both demote each other) and lists them. */
async function lockMembers(tx: Tx, orgId: string): Promise<(Member & { id: string })[]> {
  await tx.$queryRaw`SELECT id FROM "Membership" WHERE "organizationId" = ${orgId} FOR UPDATE`
  return tx.membership.findMany({
    where: { organizationId: orgId },
    select: { id: true, userId: true, role: true },
  })
}

function fail(e: unknown, action: string): TeamFormState {
  if (e instanceof TeamRuleError) return { error: TEAM_ERROR_MESSAGES[e.code] }
  logger.error(`${action} failed`, errorMeta(e))
  return { error: 'Could not save the change. Please try again.' }
}

export async function addTeamMember(_prev: TeamFormState, formData: FormData): Promise<TeamFormState> {
  const auth = await authorize('team:manage')
  if (!auth.ok) return { error: auth.error }

  const parsed = AddSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const { name, email, role, password } = parsed.data
  const passwordHash = await bcrypt.hash(password, 10)

  try {
    await withTenantTransaction(auth.orgId, async (tx: Tx) => {
      const members = await lockMembers(tx, auth.orgId)
      const existing = await tx.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      })
      const check = checkAdd(members, existing?.id ?? null)
      if (!check.ok) throw new TeamRuleError(check.error)

      // An existing account keeps its own password; the temporary one is only for new people.
      const user =
        existing ?? (await tx.user.create({
          // P1-T7c: the temporary password only opens the Change password page.
          data: { name, email, password: passwordHash, mustChangePassword: true },
          select: { id: true },
        }))
      const membership = await tx.membership.create({
        data: { organizationId: auth.orgId, userId: user.id, role },
      })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Membership',
        entityId: membership.id,
        action: 'CREATE',
        after: membership,
      })
    })
    revalidatePath('/settings/team')
    // One message for new and existing accounts, so an Owner cannot probe which
    // emails are registered with other companies.
    return {
      success: true,
      message:
        'Added. If they are new, give them the email and temporary password: they will be asked to choose their own password when they first sign in.',
    }
  } catch (e) {
    return fail(e, 'addTeamMember')
  }
}

export async function changeTeamRole(_prev: TeamFormState, formData: FormData): Promise<TeamFormState> {
  const auth = await authorize('team:manage')
  if (!auth.ok) return { error: auth.error }

  const parsed = ChangeSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: 'Choose a role.' }
  const { userId, role } = parsed.data

  try {
    const changed = await withTenantTransaction(auth.orgId, async (tx: Tx) => {
      const members = await lockMembers(tx, auth.orgId)
      const check = checkRoleChange(members, userId, role as Role)
      if (!check.ok) throw new TeamRuleError(check.error)
      const before = await tx.membership.findFirst({ where: { organizationId: auth.orgId, userId } })
      if (before.role === role) return false
      const after = await tx.membership.update({ where: { id: before.id }, data: { role } })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Membership',
        entityId: before.id,
        action: 'UPDATE',
        before,
        after,
      })
      return true
    })
    revalidatePath('/settings/team')
    return {
      success: true,
      message: changed ? 'Role changed. It applies within 5 minutes.' : 'No change: they already have that role.',
    }
  } catch (e) {
    return fail(e, 'changeTeamRole')
  }
}

export async function removeTeamMember(_prev: TeamFormState, formData: FormData): Promise<TeamFormState> {
  const auth = await authorize('team:manage')
  if (!auth.ok) return { error: auth.error }

  const parsed = RemoveSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: 'Choose a person.' }
  const { userId } = parsed.data

  try {
    await withTenantTransaction(auth.orgId, async (tx: Tx) => {
      const members = await lockMembers(tx, auth.orgId)
      const check = checkRemoval(members, userId, auth.session.user.id)
      if (!check.ok) throw new TeamRuleError(check.error)
      const before = await tx.membership.findFirst({ where: { organizationId: auth.orgId, userId } })
      await tx.membership.delete({ where: { id: before.id } })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Membership',
        entityId: before.id,
        action: 'DELETE',
        before,
      })
    })
    revalidatePath('/settings/team')
    return { success: true, message: 'Removed. They lose access within 5 minutes.' }
  } catch (e) {
    return fail(e, 'removeTeamMember')
  }
}
