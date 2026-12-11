import { requirePagePermission } from '@/lib/auth/guard'
import CustomerForm from './CustomerForm'

export default async function NewCustomerPage() {
  await requirePagePermission('customer:create')

  return (
    <div className="max-w-2xl p-4 md:p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">New Customer</h1>
        <p className="text-sm text-gray-500">
          Add a customer for invoicing and follow-ups
        </p>
      </div>

      <CustomerForm />
    </div>
  )
}
