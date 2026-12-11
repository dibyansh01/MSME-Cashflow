import { getTenantClient } from '@/lib/db/tenant'
import { roundHalfUp2 } from '@/lib/money'
import { assessCustomerRisk, type RiskInvoice } from '@/lib/domain/receivables/risk'
import { todayIST } from '@/lib/utils/date'

/** Loads customers with their invoices and follow-ups, then rates each one (pure rule in lib/domain). */
export async function getCustomerRiskSummary(orgId?: string) {
  const db = getTenantClient(orgId)
  const customers: { id: string; name: string; invoices: RiskInvoice[] }[] =
    await db.customer.findMany({
      include: { invoices: { include: { followUps: true } } },
    })
  const today = todayIST()

  return customers.map((customer) => {
    const r = assessCustomerRisk(customer.invoices, today)
    return {
      customerId: customer.id,
      customerName: customer.name,
      // reason: display-only number for the dashboard JSON (unchanged contract)
      totalOutstanding: roundHalfUp2(r.totalOutstanding).toNumber(),
      oldestDueDays: r.oldestDueDays,
      brokenPromises: r.brokenPromises,
      risk: r.risk,
    }
  })
}
