'use server'

import { revalidatePath } from 'next/cache'
import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { writeAudit } from '@/lib/audit'
import { errorMeta, logger } from '@/lib/logger'
import { CustomerInput, firstIssue } from '@/lib/validation/parties'

export type CustomerFormState = {
  error?: string
  success?: boolean
}

/** Adds a customer (P2-T4a: GSTIN, credit limit, segment). Audited. */
export async function createCustomer(_prev: CustomerFormState, formData: FormData): Promise<CustomerFormState> {
  const auth = await authorize('customer:create')
  if (!auth.ok) return { error: auth.error }
  const parsed = CustomerInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  try {
    await withTenantTransaction(auth.orgId, async (tx) => {
      const row = await tx.customer.create({ data: parsed.data })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Customer',
        entityId: row.id,
        action: 'CREATE',
        after: row,
      })
    })
    revalidatePath('/customers')
    return { success: true }
  } catch (e) {
    logger.error('createCustomer failed', errorMeta(e))
    return { error: 'Could not save the customer. Please try again.' }
  }
}

/** Edits a customer's details. Same permission as adding one. Audited with before/after. */
export async function updateCustomer(_prev: CustomerFormState, formData: FormData): Promise<CustomerFormState> {
  const auth = await authorize('customer:create')
  if (!auth.ok) return { error: auth.error }
  const id = formData.get('id')
  if (typeof id !== 'string' || !id) return { error: 'Customer not found.' }
  const parsed = CustomerInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  try {
    const found = await withTenantTransaction(auth.orgId, async (tx) => {
      const before = await tx.customer.findUnique({ where: { id } })
      if (!before) return false
      const after = await tx.customer.update({ where: { id }, data: parsed.data })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Customer',
        entityId: id,
        action: 'UPDATE',
        before,
        after,
      })
      return true
    })
    if (!found) return { error: 'Customer not found.' }
    revalidatePath('/customers')
    return { success: true }
  } catch (e) {
    logger.error('updateCustomer failed', errorMeta(e))
    return { error: 'Could not save the customer. Please try again.' }
  }
}
