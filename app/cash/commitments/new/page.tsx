import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { todayInputValue } from '@/lib/services/receiptReads'
import CommitmentForm from '../CommitmentForm'

export default async function NewCommitmentPage() {
  await requirePagePermission('cash:manage')
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/cash" className="text-sm text-gray-500 hover:underline">
          ← Cash and commitments
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Add commitment / भुगतान जोड़ें</h1>
        <p className="text-sm text-gray-500">A payment you know is coming that isn’t a vendor bill: salary, rent, loan EMI, GST or TDS.</p>
      </div>
      <CommitmentForm
        values={{ label: '', kind: 'SALARY', amount: '', frequency: 'MONTHLY', firstDueOn: todayInputValue(), endsOn: '', active: true, notes: '' }}
      />
    </div>
  )
}
