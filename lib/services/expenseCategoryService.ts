import { getTenantClient } from '@/lib/db/tenant';

export async function getExpenseCategories(orgId?: string) {
  const db = getTenantClient(orgId);
  return db.expenseCategory.findMany({
    orderBy: { name: 'asc' },
  });
}