import { requirePagePermission } from '@/lib/auth/guard'
import { getExpenseCategories } from '@/lib/services/expenseCategoryService'
import ExpenseForm from './ExpenseForm'

export default async function NewExpensePage() {
  const auth = await requirePagePermission('expense:create')

  const { db, orgId } = auth

  const [categories, vendors] = await Promise.all([
    getExpenseCategories(orgId),
    db.vendor.findMany({ orderBy: { name: 'asc' } }),
  ])

  return (
    <div className="p-6 max-w-xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">New Expense</h1>
        <p className="text-sm text-gray-500">
          Record a new business expense
        </p>
      </div>

      <ExpenseForm categories={categories} vendors={vendors} />
    </div>
  )
}