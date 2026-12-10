import { requirePagePermission } from '@/lib/auth/guard'
import Link from 'next/link'
import { formatINR, add, isPositive, zero } from '@/lib/money'

export default async function VendorInvoiceDetail({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { db } = await requirePagePermission('payable:view')
  const invoice = await db.vendorInvoice.findUnique({
    where: { id: id },
    include: {
      vendor: true,
      payments: { orderBy: { paymentDate: 'desc' } },
    },
  })

  if (!invoice) return <div className="p-6">Invoice not found</div>

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          Vendor Invoice {invoice.invoiceNo}
        </h1>
        <p className="text-gray-600">
          {invoice.vendor.name}
        </p>
      </div>

      {/* Invoice Summary */}
      <div className="grid grid-cols-2 gap-4 border rounded p-4">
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
        <Link
          href={`/vendor-invoices/${invoice.id}/payment`}
          className="px-4 py-2 border rounded hover:bg-gray-50 bg-black text-white"
        >
          + Add Payment
        </Link>
      </div>

      {/* Payment History */}
      <div className="border rounded p-4">
        <h2 className="font-bold mb-3">Payment History</h2>

        {invoice.payments.length === 0 && (
          <div className="text-gray-500">
            No payments yet
          </div>
        )}

        <ul className="space-y-2">
          {invoice.payments.map((p: any) => (
            <li key={p.id} className="border-b pb-2">
              <div className="text-sm font-medium">
                {formatINR(p.amount)} — {p.method}
              </div>
              <div className="text-xs text-gray-600">
                {new Date(p.paymentDate).toLocaleDateString()}
                {p.reference && ` | Ref: ${p.reference}`}
              </div>
              {p.notes && (
                <div className="text-xs text-gray-500">
                  {p.notes}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}