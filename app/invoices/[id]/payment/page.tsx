import { requirePagePermission } from '@/lib/auth/guard'
import Link from 'next/link'
import PaymentForm from './PaymentForm'

export default async function AddPaymentPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  const { db } = await requirePagePermission('receipt:record')
  const invoice: { customerId: string } | null = await db.invoice.findUnique({
    where: { id },
    select: { customerId: true },
  })
  if (!invoice) return <div className="p-6">Invoice not found</div>
  const { customerId } = invoice

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-2xl font-bold mb-4">
        Add Payment
      </h1>

      <p className="mb-4 text-sm text-gray-600">
        One payment covering several invoices, or an advance?{' '}
        <Link href={`/receipts/new?customerId=${customerId}`} className="text-blue-600 underline">
          Record it as one receipt
        </Link>
        .
      </p>

      <PaymentForm invoiceId={id} />
    </div>
  )
}
