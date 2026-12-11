import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { findMemberNames } from '@/lib/db/users'
import { openInvoiceRows, todayInputValue } from '@/lib/services/receiptReads'
import PromiseForm from './PromiseForm'

/** Log a customer's promise to pay (P2-T5a). */
export default async function NewPromisePage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  const { db, orgId, session } = await requirePagePermission('followup:create')
  const { customerId } = await searchParams
  const customers: { id: string; name: string }[] = await db.customer.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  })
  const customer = customerId ? customers.find((c) => c.id === customerId) : undefined
  const [invoices, names] = await Promise.all([
    customer ? openInvoiceRows(db, customer.id) : Promise.resolve([]),
    findMemberNames(orgId),
  ])

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/promises" className="text-sm text-gray-500 hover:underline">
          ← Promises
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Log a promise / वादा दर्ज करें</h1>
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="block flex-1 text-sm">
          <span className="mb-1 block font-medium">Customer / ग्राहक *</span>
          <select
            name="customerId"
            defaultValue={customer?.id ?? ''}
            required
            className="w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
          >
            <option value="" disabled>
              Choose a customer
            </option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-lg border border-gray-300 px-4 py-2 text-sm dark:border-gray-700">
          Next
        </button>
      </form>
      {customerId && !customer && <p className="text-sm text-red-600">Customer not found.</p>}
      {customer && (
        <PromiseForm
          key={customer.id}
          customerId={customer.id}
          invoices={invoices.map((i) => ({ id: i.id, label: `${i.invoiceNo} · ${i.outstandingLabel} due ${i.dueDate}` }))}
          members={[...names].map(([id, name]) => ({ id, name }))}
          me={session.user.id}
          today={todayInputValue()}
        />
      )}
    </div>
  )
}
