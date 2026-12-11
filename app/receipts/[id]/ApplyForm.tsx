'use client'

import { useActionState } from 'react'
import { applyOnAccount, type ReceiptFormState } from '../actions'
import AllocationFields from '../AllocationFields'
import type { OpenInvoiceRow } from '@/lib/services/receiptReads'

/** Applies money a receipt holds on account to the customer's invoices (P2-T2b). */
export default function ApplyForm({ receiptId, invoices }: { receiptId: string; invoices: OpenInvoiceRow[] }) {
  const [state, action, pending] = useActionState<ReceiptFormState, FormData>(applyOnAccount, {})
  return (
    <form action={action} className="space-y-4 rounded-xl border border-orange-200 bg-white p-5 dark:border-orange-900 dark:bg-gray-900">
      <h2 className="font-semibold">Apply money on account / एडवांस को बिलों में लगाएँ</h2>
      <input type="hidden" name="receiptId" value={receiptId} />
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">
          ✅ {state.message}
        </p>
      )}
      <AllocationFields key={state.message ?? ''} invoices={invoices} allowOnAccount={false} />
      {invoices.length > 0 && (
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60"
        >
          {pending ? 'Applying…' : 'Apply'}
        </button>
      )}
    </form>
  )
}
