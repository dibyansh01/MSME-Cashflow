import { requirePagePermission } from '@/lib/auth/guard'
import InvoiceForm from './InvoiceForm'

export default async function NewInvoicePage() {
  const auth = await requirePagePermission('invoice:create')

  const { db } = auth
  const customers = await db.customer.findMany({
    orderBy: { name: 'asc' },
  })

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-2xl font-bold mb-4">New Invoice</h1>
      <InvoiceForm customers={customers} />
    </div>
  )
}
