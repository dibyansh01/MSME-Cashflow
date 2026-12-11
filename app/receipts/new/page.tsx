import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { openInvoiceRows, todayInputValue } from '@/lib/services/receiptReads'
import ReceiptForm from './ReceiptForm'

/** Record money received from a customer and split it across their invoices (P2-T2b). */
export default async function NewReceiptPage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string }>
}) {
  const { db } = await requirePagePermission('receipt:record')
  const { customerId } = await searchParams
  const customers: { id: string; name: string }[] = await db.customer.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } })
  const customer = customerId ? customers.find((c) => c.id === customerId) : undefined
  const invoices = customer ? await openInvoiceRows(db, customer.id) : []

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/receipts" className="text-sm text-gray-500 hover:underline">
          ← Receipts
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Record a receipt / भुगतान दर्ज करें</h1>
        <p className="text-sm text-gray-500">
          One payment from a customer can settle several invoices. Anything not applied stays on account as an advance.
        </p>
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
          Show invoices
        </button>
      </form>

      {customerId && !customer && <p className="text-sm text-red-600">Customer not found.</p>}
      {customer && <ReceiptForm key={customer.id} customerId={customer.id} invoices={invoices} today={todayInputValue()} />}
    </div>
  )
}
