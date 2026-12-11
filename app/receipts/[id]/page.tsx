import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import { formatINR, isPositive, sub, type Decimal } from '@/lib/money'
import { formatDateOnly } from '@/lib/utils/date'
import { openInvoiceRows, receiptOnAccount } from '@/lib/services/receiptReads'
import ApplyForm from './ApplyForm'

const METHOD: Record<string, string> = { BANK: 'Bank transfer', UPI: 'UPI', CHEQUE: 'Cheque', CASH: 'Cash', OTHER: 'Other' }

type Receipt = {
  id: string
  customerId: string
  amount: Decimal
  receivedOn: Date
  method: string
  reference: string | null
  notes: string | null
  isOpening: boolean
  customer: { name: string }
  allocations: { id: string; amount: Decimal; createdAt: Date; invoice: { id: string; invoiceNo: string } }[]
}

/** One receipt: where its money went, and what is still on account (P2-T2b). */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, role } = await requirePagePermission('invoice:view')
  const { id } = await params
  const receipt: Receipt | null = await db.receipt.findUnique({
    where: { id },
    include: {
      customer: { select: { name: true } },
      allocations: { orderBy: { createdAt: 'asc' }, include: { invoice: { select: { id: true, invoiceNo: true } } } },
    },
  })
  if (!receipt) return <div className="p-6">Receipt not found.</div>

  const held = receiptOnAccount(receipt)
  const canApply = can(role, 'receipt:record') && isPositive(held)
  const invoices = canApply ? await openInvoiceRows(db, receipt.customerId) : []

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/receipts" className="text-sm text-gray-500 hover:underline">
          ← Receipts
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
          {formatINR(receipt.amount)} from {receipt.customer.name}
        </h1>
        <p className="text-sm text-gray-500">
          {receipt.isOpening ? 'Paid before the invoice was entered' : METHOD[receipt.method] ?? receipt.method} ·{' '}
          {formatDateOnly(receipt.receivedOn)}
          {receipt.reference && ` · Ref ${receipt.reference}`}
        </p>
        {receipt.notes && <p className="mt-1 text-sm text-gray-600">{receipt.notes}</p>}
      </div>

      <div className="grid grid-cols-3 gap-3 rounded-xl border border-gray-200 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900">
        <div>
          <div className="text-gray-500">Received</div>
          <div className="font-semibold">{formatINR(receipt.amount)}</div>
        </div>
        <div>
          <div className="text-gray-500">Applied to invoices</div>
          <div className="font-semibold">{formatINR(sub(receipt.amount, held))}</div>
        </div>
        <div>
          <div className="text-gray-500">On account</div>
          <div className={`font-semibold ${isPositive(held) ? 'text-orange-600' : ''}`}>{formatINR(held)}</div>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="mb-2 font-semibold">Applied to / किन बिलों में लगा</h2>
        {receipt.allocations.length === 0 ? (
          <p className="text-sm text-gray-500">Not applied to any invoice yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            {receipt.allocations.map((a) => (
              <li key={a.id} className="flex justify-between py-2">
                <Link href={`/invoices/${a.invoice.id}`} className="text-blue-600 hover:underline">
                  Invoice {a.invoice.invoiceNo}
                </Link>
                <span>{formatINR(a.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {canApply && <ApplyForm receiptId={receipt.id} invoices={invoices} />}
    </div>
  )
}
