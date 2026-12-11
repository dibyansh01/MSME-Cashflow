'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { formatINR, parseAmountInput } from '@/lib/money'
import { formatDateOnly, parseDateOnly } from '@/lib/utils/date'
import { recordPromise } from '@/lib/services/promiseService'
import { promiseRefusal } from './messages'
import { errorMeta, logger } from '@/lib/logger'

export type PromiseFormState = { error?: string; success?: boolean; message?: string }

const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))

const PromiseInput = z.object({
  customerId: z.string().min(1, 'Choose a customer'),
  invoiceId: optionalId,
  assigneeId: optionalId,
  amount: z.string().trim().min(1, 'Enter the amount promised'),
  madeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date the promise was made'),
  promisedFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date they promised to pay by'),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v ? v : null)),
})

/** Log a customer's promise to pay (P2-T5a). Anyone who can log follow-ups can log promises. */
export async function logPromise(_prev: PromiseFormState, formData: FormData): Promise<PromiseFormState> {
  const auth = await authorize('followup:create')
  if (!auth.ok) return { error: auth.error }
  const parsed = PromiseInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  const amount = parseAmountInput(parsed.data.amount)
  if (!amount) return { error: 'Enter a valid amount, like 50,000 (at most 2 decimals).' }
  const madeOn = parseDateOnly(parsed.data.madeOn)
  const promisedFor = parseDateOnly(parsed.data.promisedFor)
  if (!madeOn || !promisedFor) return { error: 'Check the dates.' }

  try {
    const result = await withTenantTransaction(auth.orgId, (tx) =>
      recordPromise(tx, {
        organizationId: auth.orgId,
        customerId: parsed.data.customerId,
        invoiceId: parsed.data.invoiceId,
        assigneeId: parsed.data.assigneeId,
        amount,
        madeOn,
        promisedFor,
        notes: parsed.data.notes,
        actorId: auth.session.user.id,
      })
    )
    if (!result.ok) return { error: promiseRefusal(result) }
    revalidatePath('/promises')
    revalidatePath('/followups')
    return {
      success: true,
      message: `Promise of ${formatINR(amount)} by ${formatDateOnly(promisedFor)} saved.`,
    }
  } catch (e) {
    logger.error('logPromise failed', errorMeta(e))
    return { error: 'Could not save the promise. Please try again.' }
  }
}
