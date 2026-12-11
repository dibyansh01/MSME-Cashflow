'use server'

import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { d, roundHalfUp2, isPositive, formatINR, MoneyError, Decimal } from '@/lib/money'
import { recordReceiptForInvoice } from '@/lib/services/receiptService'
import { revalidatePath } from 'next/cache'
import { logger, errorMeta } from '@/lib/logger'
import { z } from 'zod'

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v ? v : null))

const PaymentInput = z.object({
  invoiceId: z.string().min(1, 'Invoice ID is required'),
  amount: z.string().trim().min(1, 'Please enter a valid payment amount'),
  method: z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE', 'OTHER'], { message: 'Choose a payment mode' }),
  reference: optionalText,
  notes: optionalText,
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Please select a valid payment date'),
})

export async function addPayment(
  prevState: { error?: string } | null,
  formData: FormData
) {
  const auth = await authorize('receipt:record')
  if (!auth.ok) return { error: auth.error }

  const parsed = PaymentInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Please check the payment details' }
  }
  const { invoiceId, amount: amountStr, method, reference, notes, paymentDate: paymentDateStr } =
    parsed.data

  let amount: Decimal
  try {
    amount = roundHalfUp2(d(amountStr))
    if (!isPositive(amount)) {
      return { error: 'Please enter a valid payment amount greater than zero' }
    }
  } catch (err) {
    if (err instanceof MoneyError) {
      return { error: err.message }
    }
    return { error: 'Please enter a valid payment amount' }
  }

  const paymentDate = new Date(paymentDateStr)
  if (isNaN(paymentDate.getTime())) {
    return { error: 'Please select a valid payment date' }
  }

  const { orgId, session } = auth
  const actorId = session.user.id

  // One transaction (lib/services/receiptService.ts): invoice locked, balance recomputed from
  // the ledger, receipt + allocation + invoice update + audit rows commit or roll back together.
  let result: Awaited<ReturnType<typeof recordReceiptForInvoice>>
  try {
    result = await withTenantTransaction(orgId, (tx) =>
      recordReceiptForInvoice(tx, {
        invoiceId,
        amount,
        receivedOn: paymentDate,
        method,
        reference,
        notes,
        actorId,
      })
    )
  } catch (e) {
    logger.error('addPayment failed', errorMeta(e))
    return { error: 'Could not record the payment. Please try again.' }
  }

  if (!result.ok) {
    if (result.error === 'INVOICE_NOT_FOUND') return { error: 'Invoice not found' }
    if (result.error !== 'EXCEEDS_OUTSTANDING') {
      return { error: 'Please enter a valid payment amount greater than zero' }
    }
    return {
      error: `Payment exceeds outstanding balance. Outstanding is ${formatINR(result.outstanding)}`,
    }
  }

  revalidatePath(`/invoices/${invoiceId}`)
  revalidatePath('/invoices')
  revalidatePath('/dashboard')

  return { success: true, message: 'Payment recorded successfully!' }
}
