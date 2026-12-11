import { requirePagePermission } from '@/lib/auth/guard'
import VendorForm, { type VendorValues } from '../../new/VendorForm'

/** Edit a vendor's details (P2-T4a). */
export default async function EditVendorPage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requirePagePermission('vendor:create')
  const { id } = await params
  const v: VendorValues | null = await db.vendor.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      creditTerms: true,
      notes: true,
      gstin: true,
      udyamNumber: true,
      msmeCategory: true,
      hasWrittenAgreement: true,
      agreedCreditDays: true,
    },
  })
  if (!v) return <div className="p-6">Vendor not found.</div>
  return (
    <div className="max-w-2xl p-4 md:p-6">
      <h1 className="mb-6 text-2xl font-bold">Edit vendor</h1>
      <VendorForm vendor={v} />
    </div>
  )
}
