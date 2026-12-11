import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import Link from 'next/link'
import { formatDateOnly } from '@/lib/utils/date'
import { formatINR, add, isPositive, zero, type Decimal } from '@/lib/money'

const ADJUSTMENT_LABEL: Record<string, string> = {
  TDS: 'TDS deducted by customer',
  DISCOUNT: 'Discount allowed',
  SHORT_PAY: 'Short payment accepted',
  WRITE_OFF: 'Written off',
}


export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { db, role } = await requirePagePermission('invoice:view')

  const { id } = await params

  if (!id) {
    return <div className="p-6">Invalid invoice ID </div>
  }


  const invoice = await db.invoice.findUnique({
    where: { id: id },
    include: {
      customer: true,
      followUps: {
        orderBy: { createdAt: 'desc' },
      },
      allocations: {
        orderBy: { createdAt: 'desc' },
        include: { receipt: true },
      },
      adjustments: { orderBy: { createdAt: 'desc' } },
      creditNotes: { orderBy: { createdAt: 'desc' } },
    },
  })

  if (!invoice) {
    return <div className="p-6">Invoice not found</div>
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          Invoice {invoice.invoiceNo}
        </h1>
        <p className="text-gray-600">
          {invoice.customer.name}
        </p>
      </div>

      {/* Invoice Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 border rounded p-4 bg-gray-50">
        <div>
          <div className="text-sm text-gray-500">
            Base Amount
          </div>
          <div className="font-bold">
            {formatINR(invoice.invoiceAmount)}
          </div>
        </div>

        {invoice.gstAmount && isPositive(invoice.gstAmount) && (
          <div>
            <div className="text-sm text-gray-500">
              GST ({invoice.gstRate}%)
            </div>
            <div className="font-bold">
              {formatINR(invoice.gstAmount)}
            </div>
          </div>
        )}

        <div>
          <div className="text-sm text-gray-500">
            Total Amount
          </div>
          <div className="font-bold text-lg">
            {formatINR(add(invoice.invoiceAmount, invoice.gstAmount ?? zero()))}
          </div>
        </div>

        <div>
          <div className="text-sm text-gray-500">
            Outstanding
          </div>
          <div className="font-bold text-red-600">
            {formatINR(invoice.outstandingAmount)}
          </div>
        </div>

        <div>
          <div className="text-sm text-gray-500">
            Due Date
          </div>
          <div>
            {new Date(invoice.dueDate).toLocaleDateString()}
          </div>
        </div>

        <div>
          <div className="text-sm text-gray-500">
            Status
          </div>
          <div>{invoice.status}</div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-4">
        {can(role, 'followup:create') && (
          <Link
            href={`/invoices/${invoice.id}/followup`}
            className="bg-black text-white px-4 py-2 rounded"
          >
            + Add Follow-up
          </Link>
        )}

        {can(role, 'receipt:record') && (
          <Link
            href={`/invoices/${invoice.id}/payment`}
            className="px-4 py-2 border rounded"
          >
            + Add Payment
          </Link>
        )}

        {can(role, 'receipt:adjust') && isPositive(invoice.outstandingAmount) && (
          <Link
            href={`/invoices/${invoice.id}/adjust`}
            className="px-4 py-2 border rounded"
          >
            TDS / discount / write-off / credit note
          </Link>
        )}

        {can(role, 'receipt:record') && (
          <Link
            href={`/receipts/new?customerId=${invoice.customerId}`}
            className="px-4 py-2 border rounded"
          >
            + Payment for several invoices
          </Link>
        )}

      </div>

      {/* Follow-up History */}
      <div className="border rounded p-4">
        <h2 className="font-bold mb-3">Follow-up History</h2>

        {invoice.followUps.length === 0 && (
          <div className="text-gray-500">
            No follow-ups yet
          </div>
        )}

        <ul className="space-y-3">
          {invoice.followUps.map((f: any) => (
            <li
              key={f.id}
              className="border-b pb-2"
            >
              <div className="text-sm">
                <strong>{f.method}</strong> — {f.status}
                <span className="text-gray-500 ml-2 text-xs">
                  {new Date(f.followUpDate).toLocaleDateString()}
                </span>
              </div>
              {f.notes && (
                <div className="text-gray-600">
                  {f.notes}
                </div>
              )}
              {f.nextFollowUpOn && (
                <div className="text-xs text-blue-600">
                  Next follow-up:{' '}
                  {new Date(
                    f.nextFollowUpOn
                  ).toLocaleDateString()}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      {/* 🔽 ADD THIS BLOCK BELOW */}

      {/* Payment History */}
      <div className="border rounded p-4">
        <h2 className="font-bold mb-3">Payment History</h2>

        {invoice.allocations.length === 0 && (
          <div className="text-gray-500">
            No payments yet
          </div>
        )}

        <ul className="space-y-2">
          {invoice.allocations.map((a: { id: string; amount: Decimal; receipt: { id: string; isOpening: boolean; method: string; receivedOn: Date; reference: string | null; notes: string | null } }) => (
            <li key={a.id} className="border-b pb-2">
              <div className="text-sm font-medium">
                {formatINR(a.amount)} — {a.receipt.isOpening ? 'Paid before entry' : a.receipt.method}
                {!a.receipt.isOpening && (
                  <Link href={`/receipts/${a.receipt.id}`} className="ml-2 text-xs font-normal text-blue-600 hover:underline">
                    View receipt
                  </Link>
                )}
              </div>
              <div className="text-xs text-gray-600">
                {formatDateOnly(a.receipt.receivedOn)}
                {a.receipt.reference && ` | Ref: ${a.receipt.reference}`}
              </div>
              {a.receipt.notes && !a.receipt.isOpening && (
                <div className="text-xs text-gray-500">
                  {a.receipt.notes}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Adjustments and credit notes (P2-T2c): reduce what's owed, not cash */}
      {(invoice.adjustments.length > 0 || invoice.creditNotes.length > 0) && (
        <div className="border rounded p-4">
          <h2 className="font-bold mb-3">Adjustments &amp; credit notes</h2>
          <ul className="space-y-2">
            {invoice.creditNotes.map((c: { id: string; creditNoteNo: string; amount: Decimal; issuedOn: Date; notes: string | null }) => (
              <li key={c.id} className="border-b pb-2 text-sm">
                <div className="font-medium">
                  {formatINR(c.amount)} — Credit note {c.creditNoteNo}
                </div>
                <div className="text-xs text-gray-600">
                  {formatDateOnly(c.issuedOn)}
                  {c.notes && ` | ${c.notes}`}
                </div>
              </li>
            ))}
            {invoice.adjustments.map((a: { id: string; type: string; amount: Decimal; adjustedOn: Date; notes: string | null }) => (
              <li key={a.id} className="border-b pb-2 text-sm">
                <div className="font-medium">
                  {formatINR(a.amount)} — {ADJUSTMENT_LABEL[a.type] ?? a.type}
                </div>
                <div className="text-xs text-gray-600">
                  {formatDateOnly(a.adjustedOn)}
                  {a.notes && ` | ${a.notes}`}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
