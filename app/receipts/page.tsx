import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import { formatINR, isPositive, type Decimal } from '@/lib/money'
import { formatDateOnly } from '@/lib/utils/date'
import { receiptOnAccount, totalOnAccount } from '@/lib/services/receiptReads'

const METHOD: Record<string, string> = { BANK: 'Bank', UPI: 'UPI', CHEQUE: 'Cheque', CASH: 'Cash', OTHER: 'Other' }
const SHOWN = 100
/** Upper bound for the on-account view, filtered after loading (BACKLOG: filter in SQL). */
const ON_ACCOUNT_SCAN = 1000

type Row = {
  id: string
  amount: Decimal
  receivedOn: Date
  method: string
  reference: string | null
  isOpening: boolean
  customer: { name: string }
  allocations: { amount: Decimal }[]
}

/** Money received from customers, newest first, with what is still on account (P2-T2b). */
export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ onAccount?: string }>
}) {
  const { db, role } = await requirePagePermission('invoice:view')
  const onlyOnAccount = (await searchParams).onAccount === '1'

  const [rows, held]: [Row[], Decimal] = await Promise.all([
    db.receipt.findMany({
      where: { isOpening: false },
      orderBy: [{ receivedOn: 'desc' }, { createdAt: 'desc' }],
      take: onlyOnAccount ? ON_ACCOUNT_SCAN : SHOWN,
      select: {
        id: true,
        amount: true,
        receivedOn: true,
        method: true,
        reference: true,
        isOpening: true,
        customer: { select: { name: true } },
        allocations: { select: { amount: true } },
      },
    }),
    totalOnAccount(db),
  ])
  const list = rows
    .map((r) => ({ ...r, onAccount: receiptOnAccount(r) }))
    .filter((r) => !onlyOnAccount || isPositive(r.onAccount))

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Receipts / प्राप्तियाँ</h1>
          <p className="text-sm text-gray-500">
            Money received from customers. Held on account (advances not yet applied):{' '}
            <strong className="text-gray-900 dark:text-gray-100">{formatINR(held)}</strong>
          </p>
        </div>
        {can(role, 'receipt:record') && (
          <Link href="/receipts/new" className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600">
            + Record receipt
          </Link>
        )}
      </div>

      <div className="flex gap-3 text-sm">
        <Link href="/receipts" className={onlyOnAccount ? 'text-gray-500 hover:underline' : 'font-semibold'}>
          Latest {SHOWN}
        </Link>
        <Link href="/receipts?onAccount=1" className={onlyOnAccount ? 'font-semibold' : 'text-gray-500 hover:underline'}>
          With money on account
        </Link>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Date</th>
              <th className="p-3">Customer</th>
              <th className="p-3 text-right">Amount</th>
              <th className="p-3 text-right">On account</th>
              <th className="p-3">Mode</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-gray-500">
                  {onlyOnAccount ? 'No money is held on account.' : 'No receipts yet.'}
                </td>
              </tr>
            )}
            {list.map((r) => (
              <tr key={r.id} className="border-t border-gray-100 dark:border-gray-800">
                <td className="p-3 whitespace-nowrap">
                  <Link href={`/receipts/${r.id}`} className="text-blue-600 hover:underline">
                    {formatDateOnly(r.receivedOn)}
                  </Link>
                </td>
                <td className="p-3">{r.customer.name}</td>
                <td className="p-3 text-right">{formatINR(r.amount)}</td>
                <td className={`p-3 text-right ${isPositive(r.onAccount) ? 'font-medium text-orange-600' : 'text-gray-400'}`}>
                  {isPositive(r.onAccount) ? formatINR(r.onAccount) : '—'}
                </td>
                <td className="p-3">
                  {METHOD[r.method] ?? r.method}
                  {r.reference && <span className="ml-1 text-xs text-gray-500">{r.reference}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
