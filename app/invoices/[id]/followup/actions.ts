'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { logger, errorMeta } from '@/lib/logger'
import { parseAmountInput } from '@/lib/money'
import { parseDateOnly, todayIST } from '@/lib/utils/date'
import { recordPromise } from '@/lib/services/promiseService'
import { promiseRefusal } from '@/app/promises/messages'

export type FollowupFormState = {
  error?: string
  success?: boolean
}

/** Date inputs always send YYYY-MM-DD; refuse anything else (DD-MM-YYYY would be ambiguous). */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const FollowUpInput = z.object({
  method: z.enum(['CALL', 'WHATSAPP', 'EMAIL', 'VISIT'], { message: 'Choose how you followed up' }),
  status: z.enum(['PROMISED', 'NO_RESPONSE', 'DISPUTED', 'PAID'], { message: 'Choose the outcome' }),
  notes: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v ? v : null)),
  nextFollowUpOn: z.union([z.literal(''), z.string().regex(ISO_DATE, 'Choose a valid next follow-up date')]).optional(),
  promiseAmount: z.string().optional(),
  promisedFor: z.union([z.literal(''), z.string().regex(ISO_DATE, 'Choose the date they promised to pay by')]).optional(),
})

class Refused extends Error {}

/**
 * Logs a follow-up. When the outcome is "Promised to pay", the amount and date are required and
 * a payment promise is saved with it in the same transaction (P2-T5a).
 */
export async function createFollowUpAction(
  invoiceId: string,
  _prev: FollowupFormState,
  formData: FormData
): Promise<FollowupFormState> {
  const auth = await authorize('followup:create')
  if (!auth.ok) return { error: auth.error }
  const parsed = FollowUpInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  const { method, status, notes } = parsed.data
  const today = todayIST()

  let nextDate: Date | null = null
  if (parsed.data.nextFollowUpOn) {
    nextDate = parseDateOnly(parsed.data.nextFollowUpOn)
    if (!nextDate) return { error: 'Check the next follow-up date.' }
    if (nextDate < today) return { error: 'Next follow-up date cannot be in the past.' }
  }

  let promise: { amount: NonNullable<ReturnType<typeof parseAmountInput>>; promisedFor: Date } | null = null
  if (status === 'PROMISED') {
    const amount = parseAmountInput(parsed.data.promiseAmount ?? '')
    if (!amount) return { error: 'Enter the amount they promised to pay (at most 2 decimals).' }
    const promisedFor = parseDateOnly(parsed.data.promisedFor ?? '')
    if (!promisedFor) return { error: 'Choose the date they promised to pay by.' }
    promise = { amount, promisedFor }
  }

  try {
    await withTenantTransaction(auth.orgId, async (tx) => {
      const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { customerId: true, status: true } })
      if (!invoice) throw new Refused('Invoice not found')
      if (invoice.status === 'PAID') throw new Refused('Cannot add follow-up on a PAID invoice.')
      const followUp = await tx.followUp.create({
        data: { invoiceId, method, status, notes, nextFollowUpOn: nextDate },
      })
      if (promise) {
        const r = await recordPromise(tx, {
          organizationId: auth.orgId,
          customerId: invoice.customerId,
          invoiceId,
          followUpId: followUp.id,
          amount: promise.amount,
          madeOn: today,
          promisedFor: promise.promisedFor,
          assigneeId: auth.session.user.id,
          notes,
          actorId: auth.session.user.id,
        })
        // Throwing rolls back the follow-up too: both are saved or neither.
        if (!r.ok) throw new Refused(promiseRefusal(r))
      }
    })
    revalidatePath(`/invoices/${invoiceId}`)
    revalidatePath('/promises')
    return { success: true }
  } catch (err) {
    if (err instanceof Refused) return { error: err.message }
    logger.error('createFollowUpAction failed', errorMeta(err))
    return { error: 'Failed to create follow-up.' }
  }
}
