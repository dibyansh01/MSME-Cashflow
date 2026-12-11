import { requirePagePermission } from '@/lib/auth/guard'
import FollowupForm from './FollowupForm'
import { d } from '@/lib/money'
import { todayInputValue } from '@/lib/services/receiptReads'

export default async function AddFollowupPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { db } = await requirePagePermission('followup:create')
  const { id } = await params

  const invoice = await db.invoice.findUnique({
    where: { id: id },
    include: { customer: true },
  })

  if (!invoice) {
    return <div className="p-6">Invoice not found</div>
  }

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-2xl font-bold mb-2">
        Add Follow-up
      </h1>

      <p className="text-sm text-gray-600 mb-4">
        {invoice.customer.name} — {invoice.invoiceNo}
      </p>

      <FollowupForm invoiceId={invoice.id} outstanding={d(invoice.outstandingAmount).toFixed(2)} today={todayInputValue()} />
    </div>
  )
}
