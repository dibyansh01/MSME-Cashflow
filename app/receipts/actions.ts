'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { authorize, type Authorized } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { d, formatINR, MoneyError, type Decimal } from '@/lib/money'
import { parseDateOnly, todayIST } from '@/lib/utils/date'
import type { AllocationLine } from '@/lib/domain/receivables/allocation'
import {
  allocateReceipt,
  recordCustomerReceipt,
  type AllocationRequest,
  type ReceiptError,
  type ReceiptResult,
} from '@/lib/services/receiptService'
import { errorMeta, logger } from '@/lib/logger'

export type ReceiptFormState = {
  error?: string
  success?: boolean
  message?: string
  receiptId?: string
}

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v ? v : null))

const MODES = ['OLDEST_FIRST', 'MANUAL', 'ON_ACCOUNT'] as const

const ReceiptInput = z.object({
  customerId: z.string().min(1, 'Choose a customer'),
  amount: z.string().trim().min(1, 'Enter the amount received'),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date the money was received'),
  method: z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE', 'OTHER'], { message: 'Choose a payment mode' }),
  reference: optionalText,
  notes: optionalText,
  mode: z.enum(MODES, { message: 'Choose how to apply the money' }),
})

const ApplyInput = z.object({
  receiptId: z.string().min(1),
  mode: z.enum(['OLDEST_FIRST', 'MANUAL'], { message: 'Choose how to apply the money' }),
})

/** Parses a money field exactly; refuses text and more than 2 decimals instead of rounding. */
function money(raw: string): Decimal | null {
  try {
    const v = d(raw.replace(/,/g, '').trim())
    return v.decimalPlaces() > 2 ? null : v
  } catch (e) {
    if (e instanceof MoneyError) return null
    throw e
  }
}

/** Per-invoice amounts typed in the form (`alloc:<invoiceId>`); blank fields are skipped. */
function manualLines(formData: FormData): { ok: true; lines: AllocationLine[] } | { ok: false; error: string } {
  const lines: AllocationLine[] = []
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith('alloc:') || typeof value !== 'string' || value.trim() === '') continue
    const amount = money(value)
    if (!amount) return { ok: false, error: `"${value}" is not a valid amount (use at most 2 decimals).` }
    lines.push({ invoiceId: key.slice('alloc:'.length), amount })
  }
  return { ok: true, lines }
}

/** Plain-language message for a refused receipt. Invoice ids are shown as invoice numbers. */
async function explain(error: ReceiptError, db: Authorized['db']): Promise<string> {
  const invoiceNo = async (id: string) =>
    (await db.invoice.findUnique({ where: { id }, select: { invoiceNo: true } }))?.invoiceNo ?? 'an invoice'
  switch (error.code) {
    case 'AMOUNT_NOT_POSITIVE':
      return 'Enter an amount greater than zero.'
    case 'AMOUNT_MORE_THAN_2_DECIMALS':
      return 'Use at most 2 decimals (paise) for the amount.'
    case 'CUSTOMER_NOT_FOUND':
      return 'Customer not found. Refresh the page and choose again.'
    case 'RECEIPT_NOT_FOUND':
      return 'Receipt not found.'
    case 'NOTHING_ON_ACCOUNT':
      return 'This receipt has nothing left on account.'
    case 'NOTHING_TO_APPLY':
      return 'This customer has no unpaid invoices to apply the money to.'
    case 'NOT_POSITIVE':
      return `The amount for invoice ${await invoiceNo(error.invoiceId)} must be greater than zero.`
    case 'MORE_THAN_2_DECIMALS':
      return `Use at most 2 decimals for invoice ${await invoiceNo(error.invoiceId)}.`
    case 'DUPLICATE_INVOICE':
      return `Invoice ${await invoiceNo(error.invoiceId)} appears twice.`
    case 'INVOICE_NOT_FOUND':
    case 'NOT_THIS_CUSTOMER':
      return 'One of the invoices is not an open invoice of this customer. Refresh the page.'
    case 'EXCEEDS_INVOICE':
      return `Invoice ${await invoiceNo(error.invoiceId)} has only ${formatINR(error.outstanding)} outstanding.`
    case 'EXCEEDS_RECEIPT':
      return `The invoice amounts add up to ${formatINR(error.requested)}, more than the ${formatINR(error.available)} available.`
  }
}

function summary(r: Extract<ReceiptResult, { ok: true }>): string {
  const applied =
    r.invoices === 0 ? 'Nothing applied to invoices' : `${formatINR(r.allocated)} applied to ${r.invoices} invoice${r.invoices === 1 ? '' : 's'}`
  const kept = r.onAccount.isZero() ? '' : `; ${formatINR(r.onAccount)} kept on account`
  return `${applied}${kept}.`
}

function revalidate(receiptId: string) {
  revalidatePath('/receipts')
  revalidatePath(`/receipts/${receiptId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')
  revalidatePath('/customers')
}

/** Records money received from a customer: oldest invoices first, typed amounts, or all on account. */
export async function recordReceipt(_prev: ReceiptFormState, formData: FormData): Promise<ReceiptFormState> {
  const auth = await authorize('receipt:record')
  if (!auth.ok) return { error: auth.error }

  const parsed = ReceiptInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the receipt details' }
  const { customerId, method, reference, notes, mode } = parsed.data
  const amount = money(parsed.data.amount)
  if (!amount) return { error: 'Enter a valid amount (at most 2 decimals).' }
  const receivedOn = parseDateOnly(parsed.data.receivedOn)
  if (!receivedOn) return { error: 'Choose the date the money was received' }
  if (receivedOn > todayIST()) return { error: "The date can't be in the future." }
  if (receivedOn.getUTCFullYear() < 2000) return { error: 'Check the year of the date.' }

  let allocation: AllocationRequest
  if (mode === 'OLDEST_FIRST') allocation = { oldestFirst: true }
  else if (mode === 'ON_ACCOUNT') allocation = { lines: [] }
  else {
    const m = manualLines(formData)
    if (!m.ok) return { error: m.error }
    if (m.lines.length === 0) {
      return { error: 'Enter an amount for at least one invoice, or choose "Keep it all on account".' }
    }
    allocation = { lines: m.lines }
  }

  try {
    const result = await withTenantTransaction(auth.orgId, (tx) =>
      recordCustomerReceipt(tx, {
        customerId,
        amount,
        receivedOn,
        method,
        reference,
        notes,
        allocation,
        actorId: auth.session.user.id,
      })
    )
    if (!result.ok) return { error: await explain(result.error, auth.db) }
    revalidate(result.receiptId)
    return { success: true, receiptId: result.receiptId, message: `Receipt saved. ${summary(result)}` }
  } catch (e) {
    logger.error('recordReceipt failed', errorMeta(e))
    return { error: 'Could not save the receipt. Please try again.' }
  }
}

/** Applies money a receipt holds on account to the customer's invoices. */
export async function applyOnAccount(_prev: ReceiptFormState, formData: FormData): Promise<ReceiptFormState> {
  const auth = await authorize('receipt:record')
  if (!auth.ok) return { error: auth.error }

  const parsed = ApplyInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  const { receiptId, mode } = parsed.data

  let allocation: AllocationRequest = { oldestFirst: true }
  if (mode === 'MANUAL') {
    const m = manualLines(formData)
    if (!m.ok) return { error: m.error }
    if (m.lines.length === 0) return { error: 'Enter an amount for at least one invoice.' }
    allocation = { lines: m.lines }
  }

  try {
    const result = await withTenantTransaction(auth.orgId, (tx) =>
      allocateReceipt(tx, { receiptId, allocation, actorId: auth.session.user.id })
    )
    if (!result.ok) return { error: await explain(result.error, auth.db) }
    revalidate(receiptId)
    return { success: true, receiptId, message: summary(result) }
  } catch (e) {
    logger.error('applyOnAccount failed', errorMeta(e))
    return { error: 'Could not apply the money. Please try again.' }
  }
}
