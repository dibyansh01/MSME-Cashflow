import { getTenantClient } from '@/lib/db/tenant'

/**
 * Fetches all customers for the active tenant, ordered by creation date (newest first).
 * @param {string} [orgId] - Optional explicit organizationId; if omitted, resolves from tenant context.
 * @returns {Promise<Customer[]>} List of customers
 */
export async function getCustomers(orgId?: string) {
  const db = getTenantClient(orgId)
  return db.customer.findMany({
    orderBy: { createdAt: 'desc' },
  })
}
