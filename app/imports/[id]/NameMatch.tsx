'use client'

import { useActionState } from 'react'
import type { NameToCheck } from '@/lib/services/importReads'
import { matchPartyAction, type ImportFormState } from '../actions'

/** One new name from the file: create it, or say it is an existing party (P3-T3). */
export default function NameMatch({
  batchId,
  item,
  partyWord,
}: {
  batchId: string
  item: NameToCheck
  partyWord: 'customer' | 'vendor'
}) {
  const [state, action, saving] = useActionState<ImportFormState, FormData>(matchPartyAction, {})
  const options = [...item.suggestions]
  if (item.matchedPartyId && !options.some((o) => o.id === item.matchedPartyId))
    options.unshift({ id: item.matchedPartyId, name: item.matchedPartyName ?? 'the chosen party', score: 0, sameName: false })

  return (
    <form action={action} className="flex flex-col gap-2 border-t border-gray-100 py-3 first:border-t-0 md:flex-row md:items-center dark:border-gray-800">
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="partyKey" value={item.partyKey} />
      <div className="md:w-1/3">
        <p className="font-medium">{item.name}</p>
        <p className="text-xs text-gray-500">
          {item.bills} bill{item.bills === 1 ? '' : 's'} · {item.total}
        </p>
      </div>
      <select
        name="partyId"
        defaultValue={item.matchedPartyId ?? ''}
        aria-label={`Who is ${item.name}?`}
        className="rounded-lg border border-gray-300 bg-white px-3 py-2 md:flex-1 dark:border-gray-700 dark:bg-gray-950"
      >
        <option value="">Create a new {partyWord}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            Same as {o.name}
            {o.sameName ? ' (same name apart from M/s, Pvt Ltd, spelling)' : o.score ? ` (${Math.round(o.score * 100)}% alike)` : ''}
          </option>
        ))}
      </select>
      <button
        disabled={saving}
        className="rounded-lg border border-gray-300 px-4 py-2 hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:hover:bg-gray-800"
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
      {state.error && (
        <p role="alert" className="text-xs text-yellow-800 md:basis-full">
          ⚠ {state.error}
        </p>
      )}
      {state.message && <p className="text-xs text-green-700 md:basis-full dark:text-green-300">✅ {state.message}</p>}
    </form>
  )
}
