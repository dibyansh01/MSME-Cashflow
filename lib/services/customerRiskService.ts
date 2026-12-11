import { getTenantClient } from '@/lib/db/tenant'
import { roundHalfUp2, type Decimal } from '@/lib/money'
import { assessCustomerRisk, PROMISE_LOOKBACK_DAYS } from '@/lib/domain/receivables/risk'
import type { PromiseStatus } from '@/lib/domain/receivables/promises'
import { listPromises } from '@/lib/services/promiseService'
import { todayIST } from '@/lib/utils/date'

type LoadedCustomer = {
  id: string
  name: string
  invoices: {
    outstandingAmount: Decimal
    dueDate: Date
    followUps: { status: string; nextFollowUpOn: Date | null; _count: { promises: number } }[]
  }[]
}

/**
 * Loads customers with their invoices, follow-ups and evaluated promises, then rates each one
 * (pure rule in lib/domain/receivables/risk.ts).
 */
/** All customers, or just one with `customerId` (the customer page). */
export async function getCustomerRiskSummary(orgId: string, customerId?: string) {
  const db = getTenantClient(orgId)
  const [customers, promises]: [LoadedCustomer[], Awaited<ReturnType<typeof listPromises>>] =
    await Promise.all([
      db.customer.findMany({
        ...(customerId ? { where: { id: customerId } } : {}),
        select: {
          id: true,
          name: true,
          invoices: {
            select: {
              outstandingAmount: true,
              dueDate: true,
              followUps: {
                select: { status: true, nextFollowUpOn: true, _count: { select: { promises: true } } },
              },
            },
          },
        },
      }),
      listPromises(db, { sinceDays: PROMISE_LOOKBACK_DAYS, customerId }),
    ])
  const today = todayIST()
  const statuses = new Map<string, PromiseStatus[]>()
  for (const p of promises) {
    const list = statuses.get(p.customerId) ?? []
    list.push(p.status)
    statuses.set(p.customerId, list)
  }

  return customers.map((customer) => {
    const invoices = customer.invoices.map((inv) => ({
      outstandingAmount: inv.outstandingAmount,
      dueDate: inv.dueDate,
      followUps: inv.followUps.map((f) => ({
        status: f.status,
        nextFollowUpOn: f.nextFollowUpOn,
        hasLoggedPromise: f._count.promises > 0,
      })),
    }))
    const r = assessCustomerRisk(invoices, today, statuses.get(customer.id) ?? [])
    return {
      customerId: customer.id,
      customerName: customer.name,
      // reason: display-only number for the dashboard JSON (unchanged contract)
      totalOutstanding: roundHalfUp2(r.totalOutstanding).toNumber(),
      oldestDueDays: r.oldestDueDays,
      brokenPromises: r.brokenPromises,
      keptPromises: r.keptPromises,
      brokenPercent: r.brokenPercent,
      risk: r.risk,
    }
  })
}
