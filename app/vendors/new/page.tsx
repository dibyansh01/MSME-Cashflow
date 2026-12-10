import { requirePagePermission } from '@/lib/auth/guard'
import VendorForm from './VendorForm'

export default async function NewVendorPage() {
  await requirePagePermission('vendor:create')

  return (
    <div className="p-6 max-w-xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">New Vendor</h1>
        <p className="text-sm text-gray-500">
          Add a vendor for tracking expenses and bills
        </p>
      </div>

      <VendorForm />
    </div>
  )
}