'use server'

import { revalidatePath } from 'next/cache'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { d, formatINR, MoneyError, type Decimal } from '@/lib/money'
import { parseDateOnly, todayIST } from '@/lib/utils/date'
import {
  ADJUSTMENT_TYPES,
  recordAdjustment,
  recordCreditNote,
  type SettlementResult,
} from '@/lib/services/receiptService'
import { errorMeta, logger } from '@/lib/logger'

export type SettleFormState = { error?: string; success?: boolean; message?: string }

const notes = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v ? v : null))
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date')

const AdjustmentInput = z.object({
  invoiceId: z.string().min(1),
  type: z.enum(ADJUSTMENT_TYPES, { message: 'Choose what kind of adjustment this is' }),
  amount: z.string().trim().min(1, 'Enter the amount'),
  date,
  notes,
  confirmWriteOff: z.literal('on').optional(),
})

const CreditNoteInput = z.object({
  invoiceId: z.string().min(1),
  creditNoteNo: z.string().trim().min(1, 'Enter the credit note number').max(50),
  amount: z.string().trim().min(1, 'Enter the amount'),
  date,
  notes,
})

/** Exact amount from the form; refuses text and more than 2 decimals instead of rounding. */
function money(raw: string): Decimal | null {
  try {
    const v = d(raw.replace(/,/g, '').trim())
    return v.decimalPlaces() > 2 ? null : v
  } catch (e) {
    if (e instanceof MoneyError) return null
    throw e
  }
}

function checkDate(raw: string): Date | string {
  const day = parseDateOnly(raw)
  if (!day) return 'Choose a date'
  if (day > todayIST()) return "The date can't be in the future."
  if (day.getUTCFullYear() < 2000) return 'Check the year of the date.'
  return day
}

function refusal(result: Exclude<SettlementResult, { ok: true }>): string {
  switch (result.error) {
    case 'INVOICE_NOT_FOUND':
      return 'Invoice not found.'
    case 'BEFORE_INVOICE_DATE':
      return "The date can't be before the invoice date."
    case 'CREDIT_NOTE_NO_TAKEN':
      return 'That credit note number is already used. Check the number.'
    case 'NOT_POSITIVE':
      return 'Enter an amount greater than zero.'
    case 'MORE_THAN_2_DECIMALS':
      return 'Use at most 2 decimals (paise) for the amount.'
    case 'EXCEEDS_OUTSTANDING':
      return `That is more than the invoice's outstanding of ${formatINR(result.outstanding)}.`
  }
}

function revalidate(invoiceId: string) {
  revalidatePath(`/invoices/${invoiceId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  revalidatePath('/customers')
}

/** TDS deducted, discount allowed, short payment accepted or write-off (P2-T2c). Owner/Accounts. */
export async function addAdjustment(_prev: SettleFormState, formData: FormData): Promise<SettleFormState> {
  const auth = await authorize('receipt:adjust')
  if (!auth.ok) return { error: auth.error }
  const parsed = AdjustmentInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  const { invoiceId, type } = parsed.data
  if (type === 'WRITE_OFF' && parsed.data.confirmWriteOff !== 'on') {
    return { error: "Tick the box to confirm the amount won't be collected." }
  }
  const amount = money(parsed.data.amount)
  if (!amount) return { error: 'Enter a valid amount (at most 2 decimals).' }
  const adjustedOn = checkDate(parsed.data.date)
  if (typeof adjustedOn === 'string') return { error: adjustedOn }

  try {
    const result = await withTenantTransaction(auth.orgId, (tx) =>
      recordAdjustment(tx, { invoiceId, type, amount, adjustedOn, notes: parsed.data.notes, actorId: auth.session.user.id })
    )
    if (!result.ok) return { error: refusal(result) }
    revalidate(invoiceId)
    return { success: true, message: `Saved. Outstanding is now ${formatINR(result.outstanding)}.` }
  } catch (e) {
    logger.error('addAdjustment failed', errorMeta(e))
    return { error: 'Could not save. Please try again.' }
  }
}

/** A credit note against this invoice (P2-T2c). Owner/Accounts. */
export async function addCreditNote(_prev: SettleFormState, formData: FormData): Promise<SettleFormState> {
  const auth = await authorize('receipt:adjust')
  if (!auth.ok) return { error: auth.error }
  const parsed = CreditNoteInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  const { invoiceId, creditNoteNo } = parsed.data
  const amount = money(parsed.data.amount)
  if (!amount) return { error: 'Enter a valid amount (at most 2 decimals).' }
  const issuedOn = checkDate(parsed.data.date)
  if (typeof issuedOn === 'string') return { error: issuedOn }

  try {
    const result = await withTenantTransaction(auth.orgId, (tx) =>
      recordCreditNote(tx, {
        invoiceId,
        creditNoteNo,
        amount,
        issuedOn,
        notes: parsed.data.notes,
        actorId: auth.session.user.id,
      })
    )
    if (!result.ok) return { error: refusal(result) }
    revalidate(invoiceId)
    return { success: true, message: `Credit note saved. Outstanding is now ${formatINR(result.outstanding)}.` }
  } catch (e) {
    // Two people saving the same number at the same moment: the unique index decides.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return { error: refusal({ ok: false, error: 'CREDIT_NOTE_NO_TAKEN' }) }
    }
    logger.error('addCreditNote failed', errorMeta(e))
    return { error: 'Could not save. Please try again.' }
  }
}
