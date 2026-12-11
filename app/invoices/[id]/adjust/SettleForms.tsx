'use client'

import { useActionState } from 'react'
import { addAdjustment, addCreditNote, type SettleFormState } from './actions'

const input =
  'w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'
const card =
  'space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900'
const button =
  'rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60'

function Notice({ state }: { state: SettleFormState }) {
  if (state.error)
    return (
      <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
        ⚠ {state.error}
      </p>
    )
  if (state.success)
    return (
      <p role="status" className="rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">
        ✅ {state.message}
      </p>
    )
  return null
}

/** Adjustment and credit-note forms for one invoice (P2-T2c). Amounts stay text in the browser. */
export default function SettleForms({
  invoiceId,
  outstanding,
  today,
}: {
  invoiceId: string
  outstanding: string
  today: string
}) {
  const [adj, adjAction, adjPending] = useActionState<SettleFormState, FormData>(addAdjustment, {})
  const [cn, cnAction, cnPending] = useActionState<SettleFormState, FormData>(addCreditNote, {})

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form action={adjAction} className={card} key={adj.message ?? 'adj'}>
        <h2 className="font-semibold">Adjustment / समायोजन</h2>
        <input type="hidden" name="invoiceId" value={invoiceId} />
        <Notice state={adj} />
        <label className="block text-sm">
          <span className="mb-1 block font-medium">What is it? *</span>
          <select name="type" required defaultValue="" className={input}>
            <option value="" disabled>
              Choose
            </option>
            <option value="TDS">TDS deducted by the customer / ग्राहक द्वारा काटा गया TDS</option>
            <option value="DISCOUNT">Discount allowed / छूट</option>
            <option value="SHORT_PAY">Short payment accepted / कम भुगतान स्वीकार</option>
            <option value="WRITE_OFF">Write off: won&apos;t be collected / बट्टे खाते</option>
          </select>
        </label>
        <label className="flex items-start gap-2 text-xs text-gray-600">
          <input type="checkbox" name="confirmWriteOff" className="mt-0.5" />
          <span>
            For a write-off: I confirm this amount won&apos;t be collected. (Needed only for write-offs; a write-off
            can&apos;t be undone yet.)
          </span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Amount (₹) *</span>
          <input name="amount" inputMode="decimal" required className={input} />
          <span className="mt-1 block text-xs text-gray-500">At most the outstanding, {outstanding}.</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Date *</span>
          <input name="date" type="date" required defaultValue={today} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Notes</span>
          <input name="notes" placeholder="e.g. as per customer's payment advice" className={input} />
        </label>
        <button type="submit" disabled={adjPending} className={button}>
          {adjPending ? 'Saving…' : 'Save adjustment'}
        </button>
      </form>

      <form action={cnAction} className={card} key={cn.message ?? 'cn'}>
        <h2 className="font-semibold">Credit note / क्रेडिट नोट</h2>
        <input type="hidden" name="invoiceId" value={invoiceId} />
        <Notice state={cn} />
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Credit note number *</span>
          <input name="creditNoteNo" required maxLength={50} placeholder="CN-2026-014" className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Amount (₹), as on the credit note *</span>
          <input name="amount" inputMode="decimal" required className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Date issued *</span>
          <input name="date" type="date" required defaultValue={today} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Notes</span>
          <input name="notes" placeholder="e.g. 10 units returned" className={input} />
        </label>
        <button type="submit" disabled={cnPending} className={button}>
          {cnPending ? 'Saving…' : 'Save credit note'}
        </button>
      </form>
    </div>
  )
}
