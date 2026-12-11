'use server'

import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { d, roundHalfUp2, isPositive, formatINR, MoneyError, Decimal } from '@/lib/money'
import { settlePayment } from '@/lib/domain/settlement'
import { writeAudit } from '@/lib/audit'
import { revalidatePath } from 'next/cache'
import { logger, errorMeta } from '@/lib/logger'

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

  const { orgId, session } = auth
  const actorId = session.user.id

  // Everything below runs in one transaction: the bill row is locked first, so two
  // payments recorded at the same moment are applied one after the other and can never
  // overpay. The payment, the bill update and both audit rows commit or roll back together.
  let result: { error: string } | null
  try {
    result = await withTenantTransaction(orgId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM "VendorInvoice" WHERE id = ${vendorInvoiceId} FOR UPDATE`

    const bill = await tx.vendorInvoice.findUnique({
      where: { id: vendorInvoiceId },
    })
    if (!bill) {
      return { error: 'Vendor Invoice not found' }
    }

    const settlement = settlePayment({
      invoiceAmount: bill.invoiceAmount,
      gstAmount: bill.gstAmount,
      // reason: paidAmount, not Σ payments: it includes any amount marked paid when the
      // bill was created, which has no payment row
      paidSoFar: bill.paidAmount,
      amount,
    })
    if (!settlement.ok) {
      return {
        error: `Payment exceeds outstanding balance. Outstanding is ${formatINR(settlement.outstanding)}`,
      }
    }

    const payment = await tx.vendorPayment.create({
      data: {
        vendorInvoiceId,
        amount,
        method,
        reference,
        notes,
        paymentDate,
      },
    })
    await writeAudit(tx, {
      actorId,
      entity: 'VendorPayment',
      entityId: payment.id,
      action: 'CREATE',
      after: payment,
    })

    const before = bill
    const updated = await tx.vendorInvoice.update({
      where: { id: vendorInvoiceId },
      data: {
        paidAmount: settlement.newTotalPaid,
        outstandingAmount: settlement.newOutstanding,
        status: settlement.newStatus,
      },
    })
    await writeAudit(tx, {
      actorId,
      entity: 'VendorInvoice',
      entityId: vendorInvoiceId,
      action: 'UPDATE',
      before,
      after: updated,
    })

    return null
  })
  } catch (e) {
    logger.error('addVendorPayment failed', errorMeta(e))
    return { error: 'Could not record the payment. Please try again.' }
  }

  if (result) {
    return result
  }

  revalidatePath(`/vendor-invoices/${vendorInvoiceId}`)
  revalidatePath('/vendor-invoices')
  revalidatePath('/dashboard')

  return { success: true, message: 'Payment recorded successfully!' }
}
