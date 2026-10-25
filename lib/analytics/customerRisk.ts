import { getTenantClient } from '@/lib/db/tenant'
import {
  zero,
  add,
  gt,
  roundHalfUp2,
} from '@/lib/money'

export async function getCustomerRiskSummary(orgId?: string) {
  const db = getTenantClient(orgId)
  const customers = await db.customer.findMany({
    include: {
      invoices: {
        include: {
          followUps: true,
        },
      },
    },
  })

  const today = new Date()

  return customers.map((customer: any) => {
    let dTotalOutstanding = zero()
    let oldestDueDays = 0
    let brokenPromises = 0

    for (const inv of customer.invoices) {
      if (gt(inv.outstandingAmount, 0)) {
        dTotalOutstanding = add(dTotalOutstanding, inv.outstandingAmount)

        const daysOverdue = Math.floor(
          (today.getTime() - new Date(inv.dueDate).getTime()) /
            (1000 * 60 * 60 * 24)
        )

        if (daysOverdue > oldestDueDays) {
          oldestDueDays = daysOverdue
        }

        for (const fu of inv.followUps) {
          if (
            fu.status === 'PROMISED' &&
            fu.nextFollowUpOn &&
            new Date(fu.nextFollowUpOn) < today &&
            gt(inv.outstandingAmount, 0)
          ) {
            brokenPromises++
          }
        }
      }
    }

    // Risk rules
    let risk: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW'

    if (oldestDueDays > 60 || brokenPromises >= 2) {
      risk = 'HIGH'
    } else if (oldestDueDays > 0) {
      risk = 'MEDIUM'
    }

    return {
      customerId: customer.id,
      customerName: customer.name,
      totalOutstanding: roundHalfUp2(dTotalOutstanding).toNumber(),
      oldestDueDays,
      brokenPromises,
      risk,
    }
  })
}
