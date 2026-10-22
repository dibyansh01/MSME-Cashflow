'use server'

import { prisma } from '@/lib/db/prisma'
import { getSessionOrgId } from '@/lib/db/tenant'
import { calculateGstAmounts } from '@/lib/utils/invoice'
import { d, roundHalfUp2, sub, gt, isZero, isPositive, MoneyError, Decimal } from '@/lib/money'
import { revalidatePath } from 'next/cache'

export type InvoiceFormState = {
  error?: string
  success?: boolean
}

export async function createInvoice(prevState: InvoiceFormState, formData: FormData): Promise<InvoiceFormState> {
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

  const outstandingAmount = sub(totalAmount, paidAmount)
  const invoiceDate = new Date(invoiceDateStr)

  try {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { creditTerms: true },
    })

    if (!customer) {
      return { error: 'Customer not found' }
    }

    const creditDays = customer.creditTerms ?? 0
    const dueDate = new Date(invoiceDate)
    dueDate.setDate(dueDate.getDate() + creditDays)

    let status: 'UNPAID' | 'PARTIAL' | 'PAID' = 'UNPAID'
    if (isZero(outstandingAmount)) status = 'PAID'
    else if (isPositive(paidAmount)) status = 'PARTIAL'

    const organizationId = await getSessionOrgId()
    await prisma.invoice.create({
      data: {
        organizationId,
        customerId,
        invoiceNo,
        invoiceDate,
        dueDate,
        invoiceAmount,
        gstRate,
        gstAmount,
        isGstInclusive,
        paidAmount,
        outstandingAmount,
        status,
      },
    })

    revalidatePath('/invoices')
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: 'Failed to create invoice' }
  }
}
