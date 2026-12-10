'use server'

import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import {
  d,
  zero,
  add,
  sub,
  roundHalfUp2,
  gt,
  isPositive,
  isZero,
  formatINR,
  MoneyError,
  Decimal,
} from '@/lib/money'
import { revalidatePath } from 'next/cache'

export async function addVendorPayment(
  prevState: { error?: string } | null,
  formData: FormData
) {
  const auth = await authorize('payable:pay')
  if (!auth.ok) return { error: auth.error }

  const vendorInvoiceId = formData.get('invoiceId') as string
  const amountStr = formData.get('amount') as string
  const method = formData.get('method') as string
  const reference = formData.get('reference') as string
  const notes = formData.get('notes') as string
  const paymentDateStr = formData.get('paymentDate') as string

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
  if (!vendorInvoiceId) {
    return { error: 'Vendor Invoice ID is required' }
  }
  if (isNaN(paymentDate.getTime())) {
    return { error: 'Please select a valid payment date' }
  }

  const { db, orgId } = auth

  const invoice = await db.vendorInvoice.findUnique({
    where: { id: vendorInvoiceId },
    include: { payments: true },
  })

  if (!invoice) {
    return { error: 'Vendor Invoice not found' }
  }

  const totalPaidSoFar = invoice.payments.reduce(
    (acc: Decimal, p: { amount: Decimal }) => add(acc, p.amount),
    zero()
  )

  const newTotalPaid = add(totalPaidSoFar, amount)
  const totalInvoiceAmount = add(invoice.invoiceAmount, invoice.gstAmount ?? zero())

  if (gt(newTotalPaid, totalInvoiceAmount)) {
    return {
      error: `Payment exceeds outstanding balance. Outstanding is ${formatINR(invoice.outstandingAmount)}`,
    }
  }

  const newOutstanding = sub(totalInvoiceAmount, newTotalPaid)

  let newStatus: 'UNPAID' | 'PARTIAL' | 'PAID' = 'UNPAID'
  if (isZero(newOutstanding)) {
    newStatus = 'PAID'
  } else if (isPositive(newTotalPaid)) {
    newStatus = 'PARTIAL'
  }

  await withTenantTransaction(orgId, async (tx) => {
    await tx.vendorPayment.create({
      data: {
        vendorInvoiceId,
        amount,
        method,
        reference,
        notes,
        paymentDate,
      },
    })

    await tx.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: {
        paidAmount: newTotalPaid,
        outstandingAmount: newOutstanding,
        status: newStatus,
      },
    })
  })

  revalidatePath(`/vendor-invoices/${vendorInvoiceId}`)
  revalidatePath('/vendor-invoices')
  revalidatePath('/dashboard')

  return { success: true, message: 'Payment recorded successfully!' }
}
