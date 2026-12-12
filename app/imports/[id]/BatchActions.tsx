'use client'

import { useActionState } from 'react'
import {
  commitImportAction,
  discardImportAction,
  rollbackImportAction,
  type ImportFormState,
} from '../actions'

const box = 'space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900'

function Notice({ state }: { state: ImportFormState }) {
  if (state.error)
    return (
      <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-yellow-800">
        ⚠ {state.error}
      </p>
    )
  if (state.message)
    return <p className="rounded border border-green-200 bg-green-50 p-2 text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">✅ {state.message}</p>
  return null
}

export default function BatchActions({
  batchId,
  status,
  readyCount,
  readyTotal,
}: {
  batchId: string
  status: 'PREVIEWED' | 'COMMITTED' | 'ROLLED_BACK' | 'DISCARDED'
  readyCount: number
  readyTotal: string
}) {
  const [commitState, commit, committing] = useActionState<ImportFormState, FormData>(commitImportAction, {})
  const [discardState, discard, discarding] = useActionState<ImportFormState, FormData>(discardImportAction, {})
  const [rollbackState, rollback, rollingBack] = useActionState<ImportFormState, FormData>(rollbackImportAction, {})

  // After a successful action the page re-renders with the new status; keep the result visible.
  const results = (
    <>
      <Notice state={commitState} />
      <Notice state={discardState} />
      <Notice state={rollbackState} />
    </>
  )

  if (status === 'PREVIEWED') {
    return (
      <div className={box}>
        {results}
        {readyCount > 0 ? (
          <p>
            Import <strong>{readyCount}</strong> bill{readyCount === 1 ? '' : 's'} worth <strong>{readyTotal}</strong>? Lines marked
            “To fix”, “Skipped” or “Already imported” are left out.
          </p>
        ) : (
          <p>Nothing in this file can be imported. Fix the lines below, or discard this preview.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {readyCount > 0 && (
            <form action={commit}>
              <input type="hidden" name="batchId" value={batchId} />
              <button disabled={committing} className="rounded-lg bg-orange-500 px-4 py-2 font-medium text-white hover:bg-orange-600 disabled:opacity-60">
                {committing ? 'Importing…' : `Import ${readyCount} bill${readyCount === 1 ? '' : 's'}`}
              </button>
            </form>
          )}
          <form action={discard}>
            <input type="hidden" name="batchId" value={batchId} />
            <button disabled={discarding} className="rounded-lg border border-gray-300 px-4 py-2 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
              Discard preview
            </button>
          </form>
        </div>
      </div>
    )
  }

  if (status === 'COMMITTED') {
    return (
      <form action={rollback} className={box}>
        {results}
        <input type="hidden" name="batchId" value={batchId} />
        <p className="font-medium">Undo this import / आयात वापस लें</p>
        <p className="text-gray-500">
          Removes the bills this file added, and the customers or vendors it created that nothing else uses. Not possible
          once a receipt, payment, follow-up or promise has been recorded against one of these bills.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="confirm" /> Yes, remove the bills from this import
        </label>
        <button disabled={rollingBack} className="rounded-lg border border-red-300 px-4 py-2 text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950">
          {rollingBack ? 'Undoing…' : 'Undo import'}
        </button>
      </form>
    )
  }
  const done = commitState.success || discardState.success || rollbackState.success
  return done ? <div className={box}>{results}</div> : null
}
