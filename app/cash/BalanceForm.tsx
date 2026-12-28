'use client'

import { startTransition, useActionState, type FormEvent } from 'react'
import { addBalance, removeAccountAction, removeBalanceAction, type CashFormState } from './actions'
import { Field, fieldInput } from '@/app/components/forms/Field'

function Notice({ state }: { state: CashFormState }) {
  if (state.error)
    return (
      <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
        ⚠ {state.error}
      </p>
    )
  if (state.message)
    return <p className="rounded border border-green-200 bg-green-50 p-2 text-sm text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">✅ {state.message}</p>
  return null
}

/** Enter what the bank shows today (P4-T1). */
export function BalanceForm({ today, accounts }: { today: string; accounts: string[] }) {
  const [state, action, pending] = useActionState<CashFormState, FormData>(addBalance, {})
  // Submitted by hand so an error keeps what was typed (a form action would reset the form, and
  // could silently drop the Overdrawn tick); the key clears the form only after a save.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    startTransition(() => action(data))
  }
  return (
    <form key={state.savedId ?? 'new'} onSubmit={submit} className="space-y-3">
      <Notice state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Bank account *" hint="Same name each time, e.g. “HDFC current”; earlier names are suggested.">
          {/* Pre-filled only when there is one account: with several, a wrong guess would overwrite another account's balance. */}
          <input name="accountLabel" list="bank-accounts" required maxLength={60} defaultValue={accounts.length === 1 ? accounts[0] : ''} className={fieldInput} />
          <datalist id="bank-accounts">
            {accounts.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </Field>
        <Field label="Balance (₹) *">
          <input name="balance" inputMode="decimal" required placeholder="4,20,000" className={fieldInput} />
        </Field>
        <Field label="As on *">
          <input name="asOf" type="date" required defaultValue={today} max={today} className={fieldInput} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="overdrawn" /> Overdrawn (cash credit / OD in use) — counts as minus
      </label>
      <Field label="Note">
        <input name="note" maxLength={200} className={fieldInput} />
      </Field>
      <button disabled={pending} className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60">
        {pending ? 'Saving…' : 'Save balance'}
      </button>
    </form>
  )
}

export function RemoveBalance({ id }: { id: string }) {
  const [state, action, pending] = useActionState<CashFormState, FormData>(removeBalanceAction, {})
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm('Remove this balance entry? For a wrong figure you can also enter the right one with the same or a later date.')) e.preventDefault()
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className="text-xs text-red-600 hover:underline disabled:opacity-60">
        {pending ? 'Removing…' : 'Remove'}
      </button>
      {state.error && <span className="ml-2 text-xs text-yellow-800">{state.error}</span>}
    </form>
  )
}

/** Removes every entry of an account (closed, or a mistyped name) so it leaves cash today. */
export function RemoveAccount({ label }: { label: string }) {
  const [state, action, pending] = useActionState<CashFormState, FormData>(removeAccountAction, {})
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Remove the account “${label}” and all its balance entries? Use this for a closed account or a mistyped name.`)) e.preventDefault()
      }}
      className="inline"
    >
      <input type="hidden" name="accountLabel" value={label} />
      <button disabled={pending} className="text-xs text-red-600 hover:underline disabled:opacity-60">
        {pending ? 'Removing…' : 'Remove account'}
      </button>
      {state.error && <span className="ml-2 text-xs text-yellow-800">{state.error}</span>}
    </form>
  )
}
