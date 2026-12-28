'use client'

import { useActionState } from 'react'
import { addBalance, removeBalanceAction, type CashFormState } from './actions'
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
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Bank account *" hint="Same name each time, e.g. “HDFC current”.">
          <input name="accountLabel" list="bank-accounts" required maxLength={60} defaultValue={accounts[0] ?? ''} className={fieldInput} />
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
        if (!confirm('Remove this balance entry? Use this only for a mistake; normally enter a newer balance.')) e.preventDefault()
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
