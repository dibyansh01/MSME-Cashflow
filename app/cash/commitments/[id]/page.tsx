import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission } from '@/lib/auth/guard'
import { getCommitment } from '@/lib/services/cashService'
import CommitmentForm from '../CommitmentForm'

const ymd = (dt: Date) => dt.toISOString().slice(0, 10)

export default async function EditCommitmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requirePagePermission('cash:manage')
  const { id } = await params
  const c = await getCommitment(db, id)
  if (!c) notFound()
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/cash" className="text-sm text-gray-500 hover:underline">
          ← Cash and commitments
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Edit commitment</h1>
      </div>
      <CommitmentForm
        values={{
          id: c.id,
          label: c.label,
          kind: c.kind,
          amount: c.amount.toFixed(2),
          frequency: c.frequency,
          firstDueOn: ymd(c.firstDueOn),
          endsOn: c.endsOn ? ymd(c.endsOn) : '',
          active: c.active,
          notes: c.notes ?? '',
        }}
      />
    </div>
  )
}
