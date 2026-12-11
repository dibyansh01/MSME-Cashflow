'use server'

import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { writeAudit } from '@/lib/audit'
import { calculateGstAmounts } from '@/lib/domain/gst/calculate'
import { d, roundHalfUp2, gt, isPositive, zero, MoneyError, Decimal } from '@/lib/money'
import { recordReceiptForInvoice } from '@/lib/services/receiptService'
import { revalidatePath } from 'next/cache'
import { logger, errorMeta } from '@/lib/logger'

export type InvoiceFormState = {
  error?: string
  success?: boolean
}

export async function createInvoice(prevState: InvoiceFormState, formData: FormData): Promise<InvoiceFormState> {
  const auth = await authorize('invoice:create')
  if (!auth.ok) return { error: auth.error }

  const customerId = formData.get('customerId') as string
  const invoiceNo = formData.get('invoiceNo') as string
  const invoiceDateStr = formData.get('invoiceDate') as string
  const invoiceAmountStr = formData.get('invoiceAmount') as string
  const paidAmountStr = formData.get('paidAmount') as string
  const gstRateStr = formData.get('gstRate') as string

  if (!customerId || !invoiceNo || !invoiceDateStr || !invoiceAmountStr || !paidAmountStr) {
    return { error: 'Missing required fields' }
  }

  let invoiceAmountEntered: Decimal
  let paidAmount: Decimal
  let gstRate: number | null = null

  try {
    invoiceAmountEntered = roundHalfUp2(d(invoiceAmountStr))
    paidAmount = roundHalfUp2(d(paidAmountStr))
    if (!isPositive(invoiceAmountEntered)) {
      return { error: 'Invoice amount must be greater than zero' }
    }
    if (paidAmount.isNegative()) {
      return { error: 'Paid amount cannot be negative' }
    }
    if (gstRateStr) {
      const parsedRate = Number(gstRateStr)
      if (isNaN(parsedRate) || parsedRate < 0) {
        return { error: 'Invalid GST rate' }
      }
      gstRate = parsedRate
    }
  } catch (err) {
    if (err instanceof MoneyError) {
      return { error: err.message }
    }
    return { error: 'Invalid monetary input' }
  }

  const isGstInclusive = formData.get('isGstInclusive') === 'true'

  const { baseAmount: invoiceAmount, gstAmount, totalAmount } = calculateGstAmounts({
    amountEntered: invoiceAmountEntered,
    gstRate,
    isGstInclusive
  })

  if (gt(paidAmount, totalAmount)) {
    return { error: 'Paid amount cannot be greater than total invoice amount' }
  }

  const invoiceDate = new Date(invoiceDateStr)

  try {
    const { db } = auth
    const customer = await db.customer.findUnique({
      where: { id: customerId },
      select: { creditTerms: true },
    })

    if (!customer) {
      return { error: 'Customer not found' }
    }

    const creditDays = customer.creditTerms ?? 0
    const dueDate = new Date(invoiceDate)
    dueDate.setDate(dueDate.getDate() + creditDays)

    await withTenantTransaction(auth.orgId, async (tx) => {
      const created = await tx.invoice.create({
        data: {
          customerId,
          invoiceNo,
          invoiceDate,
          dueDate,
          invoiceAmount,
          gstRate,
          gstAmount,
          isGstInclusive,
          paidAmount: zero(),
          outstandingAmount: totalAmount,
          status: 'UNPAID',
        },
      })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Invoice',
        entityId: created.id,
        action: 'CREATE',
        after: created,
      })
      // An amount already paid when the invoice is entered goes through the ledger as an
      // opening receipt (ADR 0012), which also updates paidAmount/outstanding/status.
      if (isPositive(paidAmount)) {
        const r = await recordReceiptForInvoice(tx, {
          invoiceId: created.id,
          amount: paidAmount,
          receivedOn: invoiceDate,
          method: 'OTHER',
          notes: 'Paid before the invoice was entered',
          isOpening: true,
          actorId: auth.session.user.id,
        })
        if (!r.ok) throw new Error(`opening receipt refused: ${r.error}`)
      }
    })

    revalidatePath('/invoices')
    return { success: true }
  } catch (e) {
    logger.error('createInvoice failed', errorMeta(e))
    return { error: 'Failed to create invoice' }
  }
}
