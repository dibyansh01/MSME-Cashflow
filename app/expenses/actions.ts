'use server'

import { authorize } from '@/lib/auth/guard'
import { withTenantTransaction } from '@/lib/db/tenant'
import { writeAudit } from '@/lib/audit'
import { calculateGstAmounts } from '@/lib/domain/gst/calculate'
import {
  d,
  roundHalfUp2,
  isPositive,
  MoneyError,
  Decimal,
} from '@/lib/money'
import { revalidatePath } from 'next/cache'
import { logger, errorMeta } from '@/lib/logger'

export type ExpenseFormState = {
  error?: string
  success?: boolean
}

export async function createExpense(
  prevState: ExpenseFormState,
  formData: FormData
): Promise<ExpenseFormState> {
  const auth = await authorize('expense:create')
  if (!auth.ok) return { error: auth.error }

  const expenseDateStr = formData.get('expenseDate') as string
  const categoryId = formData.get('categoryId') as string
  const vendorIdRaw = formData.get('vendorId') as string
  const amountRaw = formData.get('amount')
  const paymentMode = formData.get('paymentMode') as string
  const notes = formData.get('notes') as string

  if (!expenseDateStr || !categoryId || !amountRaw || !paymentMode) {
    return { error: 'Please fill in all required fields' }
  }

  let amountEntered: Decimal
  try {
    amountEntered = roundHalfUp2(d(amountRaw as string))
    if (!isPositive(amountEntered)) {
      return { error: 'Expense amount must be greater than zero' }
    }
  } catch (err) {
    if (err instanceof MoneyError) {
      return { error: err.message }
    }
    return { error: 'Invalid expense amount' }
  }

  try {
    const expenseDate = new Date(expenseDateStr)
    const vendorId = vendorIdRaw || null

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

    const { baseAmount: amount, gstAmount } = calculateGstAmounts({
      amountEntered,
      gstRate,
      isGstInclusive
    })
    await withTenantTransaction(auth.orgId, async (tx) => {
      const created = await tx.expense.create({
        data: {
          expenseDate,
          categoryId,
          vendorId,
          amount,
          gstAmount,
          gstRate,
          isGstInclusive,
          isGstEligible,
          paymentMode,
          notes: notes || null,
        },
      })
      await writeAudit(tx, {
        actorId: auth.session.user.id,
        entity: 'Expense',
        entityId: created.id,
        action: 'CREATE',
        after: created,
      })
    })

    revalidatePath('/expenses')
    return { success: true }
  } catch (error) {
    logger.error('createExpense failed', errorMeta(error))
    return { error: 'Failed to create expense. Please try again.' }
  }
}