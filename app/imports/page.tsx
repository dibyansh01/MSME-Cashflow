import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { listBatches } from '@/lib/services/importReads'
import { KIND_LABEL, STATUS_BADGE, STATUS_LABEL } from './labels'

/** Imports: upload Tally/Busy outstanding lists instead of typing bills (P3-T4). */
export default async function ImportsPage() {
  const { db } = await requirePagePermission('data:import')
  const batches = await listBatches(db)

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Import data / डेटा आयात</h1>
          <p className="text-sm text-gray-500">
            Upload the Bills Receivable or Bills Payable report from Tally or Busy. You see every line before anything is
            saved, and you can undo an import later.
          </p>
        </div>
        <Link href="/imports/new" className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600">
          + Upload a file
        </Link>
      </div>

      {batches.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500 dark:border-gray-700">
          <p className="font-medium text-gray-700 dark:text-gray-300">No imports yet.</p>
          <p className="mt-1">
            In Tally: Gateway → Display More Reports → Statements of Accounts → Outstandings → Bills Receivable, then
            Alt+E to export as Excel. Upload that file here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
              <tr>
                <th className="p-3">Uploaded</th>
                <th className="p-3">File</th>
                <th className="p-3">Contains</th>
                <th className="p-3 text-right">Bills</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="p-3 whitespace-nowrap">{b.createdAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                  <td className="p-3">
                    <Link href={`/imports/${b.id}`} className="text-primary hover:underline">
                      {b.fileName}
                    </Link>
                    <div className="text-xs text-gray-500">As on {b.asOf}</div>
                  </td>
                  <td className="p-3">{KIND_LABEL[b.kind]}</td>
                  <td className="p-3 text-right">
                    {b.readyCount}
                    {b.counts.ERROR > 0 && <span className="text-red-600"> · {b.counts.ERROR} to fix</span>}
                  </td>
                  <td className="p-3 text-right">{b.readyTotal}</td>
                  <td className="p-3">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_BADGE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
