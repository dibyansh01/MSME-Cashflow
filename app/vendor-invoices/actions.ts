'use server'

import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { writeAudit } from '@/lib/audit'
import { calculateGstAmounts } from '@/lib/domain/gst/calculate'
import {
  d,
  zero,
  sub,
  roundHalfUp2,
  isPositive,
  isZero,
  MoneyError,
  Decimal,
} from '@/lib/money'
import { revalidatePath } from 'next/cache'
import { logger, errorMeta } from '@/lib/logger'

export type VendorInvoiceFormState = {
  message?: string
  error?: string
  success?: boolean
}

export async function createVendorInvoice(prevState: VendorInvoiceFormState, formData: FormData): Promise<VendorInvoiceFormState> {
  const auth = await authorize('payable:create')
  if (!auth.ok) return { error: auth.error }

  const vendorId = formData.get('vendorId') as string
  const invoiceNo = formData.get('invoiceNo') as string
  const invoiceDateStr = formData.get('invoiceDate') as string
  const dueDateStr = formData.get('dueDate') as string
  const amountStr = formData.get('amount') as string
  const description = formData.get('description') as string

  if (!vendorId || !invoiceNo || !invoiceDateStr || !dueDateStr || !amountStr) {
    return { error: 'Please fill in all required fields' }
  }

  let invoiceAmountEntered: Decimal
  try {
    invoiceAmountEntered = roundHalfUp2(d(amountStr))
    if (!isPositive(invoiceAmountEntered)) {
      return { error: 'Amount must be a positive number' }
    }
  } catch (err) {
    if (err instanceof MoneyError) {
      return { error: err.message }
    }
    return { error: 'Amount must be a valid monetary value' }
  }

  const isGstInclusive = formData.get('isGstInclusive') === 'true'
  const isGstEligible = formData.get('isGstEligible') === 'true'
  const gstRateStr = formData.get('gstRate') as string
  let gstRate: number | null = null
  if (gstRateStr) {
    const parsed = Number(gstRateStr)
    if (!isNaN(parsed) && parsed >= 0) {
      gstRate = parsed
    }
  }

  const { baseAmount: invoiceAmount, gstAmount, totalAmount: grossAmount } = calculateGstAmounts({
    amountEntered: invoiceAmountEntered,
    gstRate,
    isGstInclusive
  })

  const paidAmountStr = formData.get('paidAmount') as string
  let paidAmount: Decimal = zero()
  if (paidAmountStr && paidAmountStr.trim()) {
    try {
      paidAmount = roundHalfUp2(d(paidAmountStr))
      if (paidAmount.isNegative()) {
        return { error: 'Paid amount cannot be negative' }
      }
    } catch {
      return { error: 'Invalid paid amount' }
    }
  }

  const finalOutstandingAmount = sub(grossAmount, paidAmount)

  let status: 'UNPAID' | 'PARTIAL' | 'PAID' = 'UNPAID'
  if (finalOutstandingAmount.isNegative() || isZero(finalOutstandingAmount)) {
    status = 'PAID'
  } else if (isPositive(paidAmount)) {
    status = 'PARTIAL'
  }

  const invoiceDate = new Date(invoiceDateStr)
  const dueDate = new Date(dueDateStr)

  try {
    await withTenantTransaction(auth.orgId, async (tx) => {
      const created = await tx.vendorInvoice.create({
        data: {
          vendorId,
          invoiceNo,
          invoiceDate,
          dueDate,
          invoiceAmount,
          gstAmount,
          gstRate,
          isGstInclusive,
          isGstEligible,
          paidAmount,
          outstandingAmount: finalOutstandingAmount.isNegative() ? zero() : finalOutstandingAmount,
          status,
          description,
        },
      })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'VendorInvoice',
        entityId: created.id,
        action: 'CREATE',
        after: created,
      })
    })

    revalidatePath('/vendor-invoices')
    return { success: true, message: 'Vendor Invoice created successfully' }
  } catch (e) {
    logger.error('createVendorInvoice failed', errorMeta(e))
    return { error: 'Failed to create vendor invoice' }
  }
}