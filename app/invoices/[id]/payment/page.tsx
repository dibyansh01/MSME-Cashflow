import { requirePagePermission } from '@/lib/auth/guard'
import PaymentForm from './PaymentForm'

export default async function AddPaymentPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  await requirePagePermission('receipt:record')

  return (
    <div className="p-6 max-w-xl">
      <h1 className="text-2xl font-bold mb-4">
        Add Payment
      </h1>

      <PaymentForm invoiceId={id} />
    </div>
  )
}
