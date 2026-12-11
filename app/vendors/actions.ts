'use server'

import { revalidatePath } from 'next/cache'
import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { writeAudit } from '@/lib/audit'
import { errorMeta, logger } from '@/lib/logger'
import { VendorInput, firstIssue } from '@/lib/validation/parties'

export type VendorFormState = {
  error?: string
  success?: boolean
}

/** Adds a vendor (P2-T4a: GSTIN, Udyam number, MSME category, agreement terms). Audited. */
export async function createVendor(_prev: VendorFormState, formData: FormData): Promise<VendorFormState> {
  const auth = await authorize('vendor:create')
  if (!auth.ok) return { error: auth.error }
  const parsed = VendorInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  try {
    await withTenantTransaction(auth.orgId, async (tx) => {
      const row = await tx.vendor.create({ data: parsed.data })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Vendor',
        entityId: row.id,
        action: 'CREATE',
        after: row,
      })
    })
    revalidatePath('/vendors')
    return { success: true }
  } catch (e) {
    logger.error('createVendor failed', errorMeta(e))
    return { error: 'Could not save the vendor. Please try again.' }
  }
}

/** Edits a vendor's details. Same permission as adding one. Audited with before/after. */
export async function updateVendor(_prev: VendorFormState, formData: FormData): Promise<VendorFormState> {
  const auth = await authorize('vendor:create')
  if (!auth.ok) return { error: auth.error }
  const id = formData.get('id')
  if (typeof id !== 'string' || !id) return { error: 'Vendor not found.' }
  const parsed = VendorInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  try {
    const found = await withTenantTransaction(auth.orgId, async (tx) => {
      const before = await tx.vendor.findUnique({ where: { id } })
      if (!before) return false
      const after = await tx.vendor.update({ where: { id }, data: parsed.data })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Vendor',
        entityId: id,
        action: 'UPDATE',
        before,
        after,
      })
      return true
    })
    if (!found) return { error: 'Vendor not found.' }
    revalidatePath('/vendors')
    return { success: true }
  } catch (e) {
    logger.error('updateVendor failed', errorMeta(e))
    return { error: 'Could not save the vendor. Please try again.' }
  }
}
