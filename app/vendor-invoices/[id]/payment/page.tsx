import { requirePagePermission } from '@/lib/auth/guard'
import VendorPaymentForm from './PaymentForm'

export default async function AddVendorPaymentPage({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    const { id } = await params

    await requirePagePermission('payable:pay')

    return (
        <div className="p-6 max-w-xl">
            <h1 className="text-2xl font-bold mb-4">
                Add Vendor Payment
            </h1>

            <VendorPaymentForm invoiceId={id} />
        </div>
    )
}
