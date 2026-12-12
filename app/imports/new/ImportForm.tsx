'use client'

import { startTransition, useActionState, useState, type FormEvent } from 'react'
import { startImport, type ImportFormState } from '../actions'
import { Field, fieldInput } from '@/app/components/forms/Field'
import ColumnPicker from './ColumnPicker'

export default function ImportForm({ today, choose }: { today: string; choose: boolean }) {
  const [state, action, pending] = useActionState<ImportFormState, FormData>(startImport, {})
  // The picker belongs to the file it was read from; choosing another file hides it.
  const [pickerHiddenFor, setPickerHiddenFor] = useState<ImportFormState | null>(null)
  const prompt = state.columns && pickerHiddenFor !== state ? state.columns : null
  // Submitted by hand, not via <form action>, so the chosen file stays selected when the column
  // picker appears (a form action resets the form).
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    startTransition(() => action(data))
  }
  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium">The file contains / फ़ाइल में *</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="kind" value="CUSTOMER_OUTSTANDING" defaultChecked /> What customers owe (Bills Receivable)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="kind" value="VENDOR_OUTSTANDING" /> What you owe vendors (Bills Payable)
        </label>
      </fieldset>
      <Field label="File (.xlsx or .csv) *" hint="Export from Tally with Alt+E. Old .xls files: open and save as .xlsx first. Up to 5 MB.">
        <input name="file" type="file" required accept=".xlsx,.csv" className={fieldInput} onChange={() => setPickerHiddenFor(state)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Report date (as on) *" hint="The date the report was taken. Overdue days count back from it.">
          <input name="asOf" type="date" required defaultValue={today} max={today} className={fieldInput} />
        </Field>
        <Field label="Credit days if the file has no due date" hint="Used only for lines with a bill date but no due date or overdue days.">
          <input name="creditDays" type="number" min={0} max={365} defaultValue={30} className={fieldInput} />
        </Field>
      </div>
      {choose && !prompt && <input type="hidden" name="chooseColumns" value="1" />}
      {prompt && <ColumnPicker key={JSON.stringify(prompt.guess) + prompt.rows.length} prompt={prompt} />}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60"
      >
        {pending ? 'Reading the file…' : prompt ? 'Preview with these columns' : 'Preview'}
      </button>
    </form>
  )
}
