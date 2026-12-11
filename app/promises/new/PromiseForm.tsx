'use client'

import { useActionState } from 'react'
import { logPromise, type PromiseFormState } from '../actions'
import { Field, fieldInput as input } from '@/app/components/forms/Field'

export default function PromiseForm({
  customerId,
  invoices,
  members,
  me,
  today,
}: {
  customerId: string
  invoices: { id: string; label: string }[]
  members: { id: string; name: string }[]
  me: string
  today: string
}) {
  const [state, action, pending] = useActionState<PromiseFormState, FormData>(logPromise, {})
  return (
    <form
      action={action}
      key={state.message ?? 'form'}
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      <input type="hidden" name="customerId" value={customerId} />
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount promised (₹) / राशि *">
          <input name="amount" inputMode="decimal" required className={input} placeholder="50,000" />
        </Field>
        <Field label="Promised to pay by / तारीख *">
          <input name="promisedFor" type="date" required min={today} className={input} />
        </Field>
        <Field label="Promise made on">
          <input name="madeOn" type="date" required defaultValue={today} max={today} className={input} />
        </Field>
        <Field label="For invoice (optional)" hint="Any payment from this customer counts toward the promise">
          <select name="invoiceId" defaultValue="" className={input}>
            <option value="">Not for a specific invoice</option>
            {invoices.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Who follows it up">
          <select name="assigneeId" defaultValue={me} className={input}>
            <option value="">Nobody yet</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Notes">
        <input name="notes" maxLength={500} className={input} placeholder="e.g. said on the call: after their buyer pays" />
      </Field>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60"
      >
        {pending ? 'Saving…' : 'Save promise'}
      </button>
    </form>
  )
}
