import { requirePagePermission } from '@/lib/auth/guard'
import { d } from '@/lib/money'
import type { Decimal } from '@/lib/money'
import CustomerForm from '../../new/CustomerForm'

/** Edit a customer's details (P2-T4a). */
export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requirePagePermission('customer:create')
  const { id } = await params
  const c: {
    id: string
    name: string
    phone: string | null
    email: string | null
    location: string | null
    creditTerms: number | null
    notes: string | null
    gstin: string | null
    creditLimit: Decimal | null
    segment: string | null
  } | null = await db.customer.findUnique({ where: { id } })
  if (!c) return <div className="p-6">Customer not found.</div>
  const segments: { segment: string | null }[] = await db.customer.findMany({
    where: { segment: { not: null } },
    distinct: ['segment'],
    select: { segment: true },
  })

  return (
    <div className="max-w-2xl p-4 md:p-6">
      <h1 className="mb-6 text-2xl font-bold">Edit customer</h1>
      <CustomerForm
        customer={{
          id: c.id,
          name: c.name,
          phone: c.phone,
          email: c.email,
          location: c.location,
          creditTerms: c.creditTerms,
          notes: c.notes,
          gstin: c.gstin,
          creditLimit: c.creditLimit == null ? null : d(c.creditLimit).toFixed(2),
          segment: c.segment,
        }}
        segments={segments.map((s) => s.segment!).filter(Boolean)}
      />
    </div>
  )
}
