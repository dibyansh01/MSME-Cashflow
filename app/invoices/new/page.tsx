import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { getSessionTenant } from '@/lib/db/tenant'
import InvoiceForm from './InvoiceForm'

export default async function NewInvoicePage() {
  const session = await getServerSession()

  if (!session) {
    redirect('/login')
  }

  const { db } = await getSessionTenant()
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
