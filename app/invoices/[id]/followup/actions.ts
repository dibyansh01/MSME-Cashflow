'use server'

import { authorize } from '@/lib/auth/guard'
import { revalidatePath } from 'next/cache'
import { logger, errorMeta } from '@/lib/logger'
import { todayIST } from '@/lib/utils/date'

export type FollowupFormState = {
  error?: string
  success?: boolean
}

export async function createFollowUpAction(
  invoiceId: string,
  prevState: FollowupFormState,
  formData: FormData
): Promise<FollowupFormState> {
  const auth = await authorize('followup:create')
  if (!auth.ok) return { error: auth.error }

  try {
    const method = formData.get('method') as string
    const status = formData.get('status') as string
    const notes = formData.get('notes') as string | null
    const nextFollowUpOn = formData.get('nextFollowUpOn') as string | null

    const { db } = auth

    const invoice = await db.invoice.findUnique({
      where: { id: invoiceId },
    })

    if (!invoice) {
      return { error: 'Invoice not found' }
    }

    if (invoice.status === 'PAID') {
      return { error: 'Cannot add follow-up on a PAID invoice.' }
    }

    let nextDate: Date | null = null
    if (nextFollowUpOn) {
      nextDate = new Date(nextFollowUpOn)
      const today = todayIST()

      if (nextDate < today) {
        return { error: 'Next follow-up date cannot be in the past.' }
      }
    }

    await db.followUp.create({
      data: {
        invoiceId,
        method,
        status,
        notes,
        nextFollowUpOn: nextDate,
      },
    })

    revalidatePath(`/invoices/${invoiceId}`)

    return { success: true }
  } catch (err) {
    logger.error('createFollowUpAction failed', errorMeta(err))
    return { error: 'Failed to create follow-up.' }
  }
}
