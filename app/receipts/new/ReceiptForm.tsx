'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { recordReceipt, type ReceiptFormState } from '../actions'
import AllocationFields from '../AllocationFields'
import type { OpenInvoiceRow } from '@/lib/services/receiptReads'

const input =
  'w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

export default function ReceiptForm({
  customerId,
  invoices,
  today,
}: {
  customerId: string
  invoices: OpenInvoiceRow[]
  today: string
}) {
  const [state, action, pending] = useActionState<ReceiptFormState, FormData>(recordReceipt, {})

  if (state.success) {
    return (
      <div className="space-y-3 rounded-xl border border-green-200 bg-green-50 p-5 text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">
        <p>✅ {state.message}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href={`/receipts/${state.receiptId}`} className="underline">
            View receipt
          </Link>
          <Link href={`/receipts/new?customerId=${customerId}`} className="underline" prefetch={false}>
            Record another for this customer
          </Link>
        </div>
      </div>
    )
  }

  return (
    <form
      action={action}
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      <input type="hidden" name="customerId" value={customerId} />
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Amount received (₹) / प्राप्त राशि *</span>
          <input name="amount" inputMode="decimal" required placeholder="25000" className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Received on / तारीख *</span>
          <input name="receivedOn" type="date" required defaultValue={today} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Mode / माध्यम</span>
          <select name="method" defaultValue="BANK" className={input}>
            <option value="BANK">Bank transfer (NEFT/RTGS/IMPS)</option>
            <option value="UPI">UPI</option>
            <option value="CHEQUE">Cheque</option>
            <option value="CASH">Cash</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Reference / संदर्भ</span>
          <input name="reference" placeholder="UTR / cheque no." className={input} />
        </label>
      </div>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Notes</span>
        <textarea name="notes" rows={2} className={input} />
      </label>

      <AllocationFields invoices={invoices} allowOnAccount />

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60"
      >
        {pending ? 'Saving…' : 'Save receipt'}
      </button>
    </form>
  )
}
