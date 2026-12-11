import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import { formatINR, isPositive } from '@/lib/money'
import { formatDateOnly } from '@/lib/utils/date'
import { listPromises, type PromiseRow } from '@/lib/services/promiseService'
import { findMemberNames } from '@/lib/db/users'

const TABS = [
  { key: 'open', label: 'Open / बाकी' },
  { key: 'broken', label: 'Broken / टूटे' },
  { key: 'kept', label: 'Kept / निभाए' },
] as const
const STATUS_FOR = { open: 'OPEN', broken: 'BROKEN', kept: 'KEPT' } as const
const BADGE = {
  OPEN: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200',
  BROKEN: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200',
  KEPT: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-200',
}

/** Promises to pay: open ones to chase, broken ones to escalate, kept ones for the record (P2-T5a). */
export default async function PromisesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { db, role, orgId } = await requirePagePermission('followup:view')
  const tabParam = (await searchParams).tab
  const tab = TABS.some((t) => t.key === tabParam) ? (tabParam as keyof typeof STATUS_FOR) : 'open'

  const [all, names] = await Promise.all([listPromises(db), findMemberNames(orgId)])
  const counts = { open: 0, broken: 0, kept: 0 }
  for (const p of all) counts[p.status.toLowerCase() as keyof typeof counts]++
  const rows: PromiseRow[] = all.filter((p) => p.status === STATUS_FOR[tab])
  if (tab !== 'open') rows.reverse() // most recent first for history

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Promises to pay / भुगतान के वादे</h1>
          <p className="text-sm text-gray-500">
            A promise is kept when that much is received between the day it was made and the promised date. Last 90
            days, plus everything still open.
          </p>
        </div>
        {can(role, 'followup:create') && (
          <Link href="/promises/new" className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600">
            + Log a promise
          </Link>
        )}
      </div>

      <div className="flex gap-4 border-b border-gray-200 text-sm dark:border-gray-800">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/promises?tab=${t.key}`}
            className={`-mb-px border-b-2 px-1 pb-2 ${tab === t.key ? 'border-orange-500 font-semibold' : 'border-transparent text-gray-500'}`}
          >
            {t.label} ({counts[t.key]})
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Promised for</th>
              <th className="p-3">Customer</th>
              <th className="p-3 text-right">Promised</th>
              <th className="p-3 text-right">Received in time</th>
              <th className="p-3">Status</th>
              <th className="p-3">Follow-up by</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-gray-500">
                  No {tab} promises.
                </td>
              </tr>
            )}
            {rows.map((p) => (
              <tr key={p.id} className="border-t border-gray-100 dark:border-gray-800">
                <td className="p-3 whitespace-nowrap">
                  {formatDateOnly(p.promisedFor)}
                  <div className="text-xs text-gray-500">made {formatDateOnly(p.madeOn)}</div>
                </td>
                <td className="p-3">
                  {p.customerName}
                  {p.invoiceId && (
                    <div className="text-xs">
                      <Link href={`/invoices/${p.invoiceId}`} className="text-blue-600 hover:underline">
                        Invoice {p.invoiceNo}
                      </Link>
                    </div>
                  )}
                  {p.notes && <div className="text-xs text-gray-500">{p.notes}</div>}
                </td>
                <td className="p-3 text-right">{formatINR(p.amount)}</td>
                <td className="p-3 text-right">{isPositive(p.kept) ? formatINR(p.kept) : '—'}</td>
                <td className="p-3">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${BADGE[p.status]}`}>
                    {p.status === 'OPEN' ? 'Open' : p.status === 'KEPT' ? 'Kept' : 'Broken'}
                  </span>
                </td>
                <td className="p-3">{p.assigneeId ? (names.get(p.assigneeId) ?? 'Former member') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
