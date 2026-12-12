import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission } from '@/lib/auth/guard'
import { getBatch, namesToCheck, ROW_STATUSES, ROWS_SHOWN, type RowStatus } from '@/lib/services/importReads'
import { formatINR } from '@/lib/money'
import { KIND_LABEL, ROW_BADGE, ROW_LABEL, STATUS_BADGE, STATUS_LABEL } from '../labels'
import BatchActions from './BatchActions'
import NameMatch from './NameMatch'

/** Preview or result of one import (P3-T4). */
export default async function ImportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ show?: string; columns?: string }>
}) {
  const { db } = await requirePagePermission('data:import')
  const { id } = await params
  const { show, columns: columnsFrom } = await searchParams
  const filter = (ROW_STATUSES as readonly string[]).includes(show ?? '') ? (show as RowStatus) : undefined
  const [found, names] = await Promise.all([getBatch(db, id, filter), namesToCheck(db, id)])
  if (!found) notFound()
  const toCheck = names.filter((n) => n.suggestions.length || n.matchedPartyId)
  const plainNew = names.length - toCheck.length
  const partyWord = found.batch.kind === 'VENDOR_OUTSTANDING' ? 'vendor' : 'customer'
  const { batch, rows } = found
  const toFix = batch.counts.DUPLICATE + batch.counts.SKIPPED + batch.counts.ERROR

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <Link href="/imports" className="text-sm text-gray-500 hover:underline">
          ← Imports
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{batch.fileName}</h1>
        <p className="text-sm text-gray-500">
          {KIND_LABEL[batch.kind]} · as on {batch.asOf} ·{' '}
          <span className={`rounded px-2 py-0.5 text-xs ${STATUS_BADGE[batch.status]}`}>{STATUS_LABEL[batch.status]}</span>
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {ROW_STATUSES.map((s) => (
          <Link
            key={s}
            href={filter === s ? `/imports/${id}` : `/imports/${id}?show=${s}`}
            className={`rounded-xl border p-4 ${filter === s ? 'border-orange-400' : 'border-gray-200 dark:border-gray-800'} bg-white dark:bg-gray-900`}
          >
            <p className="text-xs text-gray-500">{ROW_LABEL[s]}</p>
            <p className="mt-1 text-lg font-semibold">{batch.counts[s]}</p>
            {s === 'READY' && <p className="text-xs text-gray-500">{batch.readyTotal}</p>}
          </Link>
        ))}
      </div>

      {toCheck.length > 0 && (
        <section className="rounded-xl border border-yellow-300 bg-white p-4 text-sm dark:border-yellow-800 dark:bg-gray-900">
          <h2 className="font-medium">Check these names / नाम जाँचें</h2>
          <p className="mb-2 text-gray-500">
            These names are not exactly like any {partyWord} you have, but look close. If one is the same firm, choose it so
            its bills don’t go to a duplicate {partyWord}. Nothing is joined unless you choose it.
          </p>
          {toCheck.map((n) => (
            <NameMatch key={n.partyKey} batchId={batch.id} item={n} partyWord={partyWord} />
          ))}
          {plainNew > 0 && (
            <p className="mt-2 text-xs text-gray-500">
              {plainNew} other new name{plainNew === 1 ? '' : 's'} will be created as new {partyWord}
              {plainNew === 1 ? '' : 's'}.
            </p>
          )}
        </section>
      )}

      <BatchActions batchId={batch.id} status={batch.status} readyCount={batch.readyCount} readyTotal={batch.readyTotal} />

      {batch.status === 'PREVIEWED' && (
        <p className="text-sm text-gray-500">
          {columnsFrom === 'saved' && 'Columns: as you chose before for files with these headings. '}
          Wrong party or amount column?{' '}
          <Link href="/imports/new?choose=1" className="text-primary underline">
            Upload again and choose the columns
          </Link>{' '}
          (then discard this preview).
        </p>
      )}

      {toFix > 0 && (
        <p className="text-sm">
          <a href={`/imports/${id}/errors`} className="text-primary underline">
            Download the {toFix} line{toFix === 1 ? '' : 's'} that won’t be imported (CSV)
          </a>{' '}
          <span className="text-gray-500">to fix them in the file and upload again.</span>
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Line</th>
              <th className="p-3">Party</th>
              <th className="p-3">Bill no.</th>
              <th className="p-3">Due</th>
              <th className="p-3 text-right">Amount</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-gray-500">
                  No lines{filter ? ` with this status` : ''}.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.rowNumber} className="border-t border-gray-100 align-top dark:border-gray-800">
                <td className="p-3 text-gray-500">{r.rowNumber}</td>
                <td className="p-3">{r.party || '—'}</td>
                <td className="p-3">{r.ref || '—'}</td>
                <td className="p-3 whitespace-nowrap">{r.dueDate || '—'}</td>
                <td className="p-3 text-right whitespace-nowrap">{r.amount ? formatINR(r.amount) : '—'}</td>
                <td className="p-3">
                  <span className={`rounded px-2 py-0.5 text-xs ${ROW_BADGE[r.status]}`}>{ROW_LABEL[r.status]}</span>
                  {r.message && <div className="mt-1 text-xs text-gray-500">{r.message}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === ROWS_SHOWN && <p className="text-xs text-gray-500">Showing the first {ROWS_SHOWN} lines.</p>}
    </div>
  )
}
