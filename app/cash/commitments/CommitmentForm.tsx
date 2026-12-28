'use client'

import { startTransition, useActionState, type FormEvent } from 'react'
import { saveCommitment, type CashFormState } from '../actions'
import { Field, fieldInput } from '@/app/components/forms/Field'
import { FREQUENCY_LABEL, KIND_LABEL } from '../messages'

export type CommitmentValues = {
  id?: string
  label: string
  kind: keyof typeof KIND_LABEL
  amount: string
  frequency: keyof typeof FREQUENCY_LABEL
  firstDueOn: string
  endsOn: string
  active: boolean
  notes: string
}

export default function CommitmentForm({ values }: { values: CommitmentValues }) {
  const [state, action, pending] = useActionState<CashFormState, FormData>(saveCommitment, {})
  // Submitted by hand so an error keeps the edits (a form action would reset them to the stored values).
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    startTransition(() => action(data))
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      {values.id && <input type="hidden" name="id" value={values.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name *" hint="E.g. “Factory rent”, “Staff salary”, “Term loan EMI”.">
          <input name="label" required maxLength={100} defaultValue={values.label} className={fieldInput} />
        </Field>
        <Field label="For *">
          <select name="kind" defaultValue={values.kind} className={fieldInput}>
            {Object.entries(KIND_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount (₹) *" hint="Each time it is paid.">
          <input name="amount" inputMode="decimal" required defaultValue={values.amount} placeholder="50,000" className={fieldInput} />
        </Field>
        <Field label="How often *">
          <select name="frequency" defaultValue={values.frequency} className={fieldInput}>
            {Object.entries(FREQUENCY_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="First due date *" hint="Monthly ones repeat on this day; on the 31st, short months use their last day.">
          <input name="firstDueOn" type="date" required defaultValue={values.firstDueOn} className={fieldInput} />
        </Field>
        <Field label="Last date (optional)" hint="E.g. the last EMI. Leave empty if it doesn’t end.">
          <input name="endsOn" type="date" defaultValue={values.endsOn} className={fieldInput} />
        </Field>
      </div>
      {values.id && (
        <Field label="Status" hint="Stopped commitments stay in the list but are left out of the forecast.">
          <select name="active" defaultValue={values.active ? 'on' : 'off'} className={fieldInput}>
            <option value="on">Active</option>
            <option value="off">Stopped</option>
          </select>
        </Field>
      )}
      <Field label="Notes">
        <input name="notes" maxLength={500} defaultValue={values.notes} className={fieldInput} />
      </Field>
      <button disabled={pending} className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60">
        {pending ? 'Saving…' : 'Save'}
      </button>
    </form>
  )
}
