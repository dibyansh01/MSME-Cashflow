import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { formatINR, isPositive, type Decimal } from '@/lib/money'
import { todayInputValue } from '@/lib/services/receiptReads'
import SettleForms from './SettleForms'

/** Record TDS, discount, short payment, write-off or a credit note against one invoice (P2-T2c). */
export default async function AdjustInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requirePagePermission('receipt:adjust')
  const { id } = await params
  const invoice: { id: string; invoiceNo: string; outstandingAmount: Decimal; customer: { name: string } } | null =
    await db.invoice.findUnique({
      where: { id },
      select: { id: true, invoiceNo: true, outstandingAmount: true, customer: { select: { name: true } } },
    })
  if (!invoice) return <div className="p-6">Invoice not found</div>

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 md:p-6">
      <div>
        <Link href={`/invoices/${invoice.id}`} className="text-sm text-gray-500 hover:underline">
          ← Invoice {invoice.invoiceNo}
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
          Reduce what&apos;s owed on {invoice.invoiceNo}
        </h1>
        <p className="text-sm text-gray-500">
          {invoice.customer.name} · Outstanding <strong>{formatINR(invoice.outstandingAmount)}</strong>
        </p>
        <p className="mt-1 text-xs text-gray-500">
          These lower the amount to collect; they are not cash received. They record the amount only for cash planning
          and don&apos;t decide any tax treatment.
        </p>
      </div>
      {isPositive(invoice.outstandingAmount) ? (
        <SettleForms
          invoiceId={invoice.id}
          outstanding={formatINR(invoice.outstandingAmount)}
          today={todayInputValue()}
        />
      ) : (
        <p className="rounded-lg border border-gray-200 p-4 text-sm text-gray-600">
          Nothing is outstanding on this invoice.
        </p>
      )}
    </div>
  )
}
