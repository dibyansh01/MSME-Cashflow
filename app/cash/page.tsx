import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import { accountLabels, getCashPosition, listCommitments, recentBalances } from '@/lib/services/cashService'
import { commitmentsDue, HORIZON_DAYS } from '@/lib/domain/cashflow/commitments'
import { STALE_AFTER_DAYS } from '@/lib/domain/cashflow/cash'
import { formatINR, isNegative } from '@/lib/money'
import { addDays, formatDateOnly, todayIST } from '@/lib/utils/date'
import { BalanceForm, RemoveAccount, RemoveBalance } from './BalanceForm'
import { FREQUENCY_LABEL, KIND_LABEL } from './messages'

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900'

/** Cash today and known future payments (P4-T1): the forecast's inputs. */
export default async function CashPage() {
  const { db, role } = await requirePagePermission('cashflow:view')
  const manage = can(role, 'cash:manage')
  const today = todayIST()
  const [position, history, commitments, labels] = await Promise.all([
    getCashPosition(db, today),
    recentBalances(db),
    listCommitments(db, today),
    accountLabels(db),
  ])
  // Known payments over the forecast horizon (13 weeks, today included).
  const horizonEnd = addDays(today, HORIZON_DAYS - 1)
  const due = commitmentsDue(commitments, today, horizonEnd)

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Cash and commitments / नकद और भुगतान</h1>
        <p className="text-sm text-gray-500">What is in the bank today and the payments you know are coming. The 13-week forecast starts from these.</p>
      </div>

      <section className="grid gap-3 md:grid-cols-2">
        <div className={card}>
          <p className="text-xs text-gray-500">Cash today / आज नकद</p>
          {position ? (
            <>
              <p className={`mt-1 text-2xl font-semibold ${isNegative(position.total) ? 'text-red-600' : ''}`}>{formatINR(position.total)}</p>
              <p className="text-xs text-gray-500">
                as on {formatDateOnly(position.asOf)}
                {position.accounts.length > 1 && ` (oldest of ${position.accounts.length} accounts)`}
              </p>
              {position.stale && (
                <p role="alert" className="mt-2 rounded border border-yellow-300 bg-yellow-50 p-2 text-xs text-yellow-800">
                  ⚠ This balance is {position.ageDays} days old. Enter today’s balance so the forecast starts from the right figure
                  (older than {STALE_AFTER_DAYS} days).
                </p>
              )}
              <ul className="mt-2 space-y-1 text-sm">
                {position.accounts.map((a) => (
                  <li key={a.entryId} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {a.accountLabel}
                      {manage && (
                        <span className="ml-2">
                          <RemoveAccount label={a.accountLabel} />
                        </span>
                      )}
                    </span>
                    <span>
                      {formatINR(a.balance)} <span className="text-xs text-gray-500">· {formatDateOnly(a.asOf)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1 text-sm text-gray-500">No bank balance entered yet.{manage && ' Enter it below.'}</p>
          )}
        </div>
        <div className={card}>
          <p className="text-xs text-gray-500">Known payments in the next 13 weeks</p>
          <p className="mt-1 text-2xl font-semibold">{formatINR(due.total)}</p>
          <p className="text-xs text-gray-500">
            {due.payments} payment{due.payments === 1 ? '' : 's'} from {due.commitments} commitment{due.commitments === 1 ? '' : 's'}, till{' '}
            {formatDateOnly(horizonEnd)}. Vendor bills are counted separately.
          </p>
        </div>
      </section>

      {manage && (
        <section className={card}>
          <h2 className="mb-3 font-medium">Enter bank balance / बैंक बैलेंस</h2>
          <BalanceForm today={today.toISOString().slice(0, 10)} accounts={labels} />
        </section>
      )}

      <section className={card}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-medium">Commitments / तय भुगतान</h2>
          {manage && (
            <Link href="/cash/commitments/new" className="rounded-lg bg-orange-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-600">
              Add commitment
            </Link>
          )}
        </div>
        {commitments.length === 0 ? (
          <p className="text-sm text-gray-500">
            None yet. Add salary, rent, loan EMIs and GST/TDS payments so the forecast includes them.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th className="p-2">Name</th>
                  <th className="p-2">For</th>
                  <th className="p-2 text-right">Amount</th>
                  <th className="p-2">How often</th>
                  <th className="p-2">Next due</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {commitments.map((c) => (
                  <tr key={c.id} className={`border-t border-gray-100 dark:border-gray-800 ${c.nextDue ? '' : 'text-gray-400'}`}>
                    <td className="p-2">{c.label}</td>
                    <td className="p-2">{KIND_LABEL[c.kind]}</td>
                    <td className="p-2 text-right whitespace-nowrap">{formatINR(c.amount)}</td>
                    <td className="p-2">{FREQUENCY_LABEL[c.frequency]}</td>
                    <td className="p-2 whitespace-nowrap">{c.nextDue ? formatDateOnly(c.nextDue) : c.active ? 'Ended' : 'Stopped'}</td>
                    <td className="p-2 text-right">
                      {manage && (
                        <Link href={`/cash/commitments/${c.id}`} className="text-primary text-xs underline">
                          Edit
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {history.length > 0 && (
        <section className={card}>
          <h2 className="mb-2 font-medium">Recent balance entries</h2>
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className="border-t border-gray-100 first:border-t-0 dark:border-gray-800">
                  <td className="p-2 whitespace-nowrap">{formatDateOnly(h.asOf)}</td>
                  <td className="p-2">
                    {h.accountLabel}
                    {h.note && <span className="block text-xs text-gray-500">{h.note}</span>}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">{formatINR(h.balance)}</td>
                  <td className="p-2 text-right">{manage && <RemoveBalance id={h.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}
    </div>
  )
}
