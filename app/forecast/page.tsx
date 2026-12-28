import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth/guard'
import { getForecast } from '@/lib/services/forecastService'
import { forecastAssumptions } from '@/lib/domain/cashflow/forecast'
import { formatINR, isNegative, lt } from '@/lib/money'
import { formatDateOnly } from '@/lib/utils/date'
import { ForecastChart } from './ForecastChart'

const short = (x: Date) => formatDateOnly(x).slice(0, 6) // "04 Jan"

/** 13-week cash forecast (P4-T3, spec D4). */
export default async function ForecastPage() {
  const { db } = await requirePagePermission('cashflow:view')
  const f = await getForecast(db)
  const assumptions = forecastAssumptions(f, { money: (x) => formatINR(x), date: formatDateOnly })
  const low = f.shortfall ?? f.shortfallConservative
  const trusted = f.openingAsOf !== null && !f.openingStale
  const money = (x: Parameters<typeof formatINR>[0]) => formatINR(x)

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Cash forecast / नकदी अनुमान</h1>
        <p className="text-sm text-gray-500">
          The next 13 weeks, from the week of {formatDateOnly(f.today)}. Expected = how customers usually pay; careful = their slow case.
        </p>
      </div>

      {f.openingStale && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          The bank balance is from {formatDateOnly(f.openingAsOf!)}, more than a week old.{' '}
          <Link href="/cash" className="font-medium underline">
            Update it
          </Link>{' '}
          for a forecast you can trust.
        </p>
      )}
      {!f.openingAsOf && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          No bank balance yet, so the forecast starts from ₹0.{' '}
          <Link href="/cash" className="font-medium underline">
            Enter today&apos;s balance
          </Link>
          .
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Figure label="Cash today / आज की नकदी" value={money(f.opening)} danger={isNegative(f.opening)} />
        <Figure label="After 13 weeks (expected)" value={money(f.weeks[12].closing)} danger={lt(f.weeks[12].closing, f.safety)} />
        <Figure label="After 13 weeks (careful)" value={money(f.weeks[12].closingConservative)} danger={lt(f.weeks[12].closingConservative, f.safety)} />
      </div>

      <div
        className={`rounded-xl border p-4 text-sm ${
          low
            ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
            : trusted
              ? 'border-green-300 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-200'
              : 'border-gray-200 bg-white text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300'
        }`}
      >
        {f.shortfall && (
          <p>
            <strong>Cash runs short in the week of {formatDateOnly(f.shortfall.weekStart)}</strong> by {money(f.shortfall.amount)}; at the worst
            point you are short by {money(f.shortfall.worst)}.
          </p>
        )}
        {f.shortfallConservative && (!f.shortfall || f.shortfallConservative.weekIndex < f.shortfall.weekIndex) && (
          <p className={f.shortfall ? 'mt-1' : ''}>
            {f.shortfall ? 'If customers pay slowly, it is sooner:' : `Expected not to go below ${money(f.safety)}, but if customers pay slowly`} cash
            runs short in the week of <strong>{formatDateOnly(f.shortfallConservative.weekStart)}</strong> by {money(f.shortfallConservative.amount)}{' '}
            (worst {money(f.shortfallConservative.worst)}).
          </p>
        )}
        {!low &&
          (trusted ? (
            <p>Cash does not go below {money(f.safety)} in any of the 13 weeks, even if customers pay slowly.</p>
          ) : (
            <p>No shortfall shown, but {f.openingAsOf ? 'the bank balance is old' : 'no bank balance is entered'}, so don&apos;t rely on it yet.</p>
          ))}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <ForecastChart
          safety={Number(f.safety.toFixed(0))}
          data={f.weeks.map((w) => ({
            label: short(w.start),
            closing: Number(w.closing.toFixed(0)),
            careful: Number(w.closingConservative.toFixed(0)),
          }))}
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Week</th>
              <th className="p-3 text-right">Money in (expected)</th>
              <th className="p-3 text-right">Vendor bills</th>
              <th className="p-3 text-right">Commitments</th>
              <th className="p-3 text-right">Cash at week end</th>
              <th className="p-3 text-right">Careful</th>
            </tr>
          </thead>
          <tbody>
            {f.weeks.map((w) => (
              <tr key={w.start.toISOString()} className="border-t border-gray-100 dark:border-gray-800">
                <td className="p-3 whitespace-nowrap">
                  {short(w.start)} – {short(w.end)}
                </td>
                <td className="p-3 text-right">{money(w.receipts)}</td>
                <td className="p-3 text-right">{money(w.payments)}</td>
                <td className="p-3 text-right">{money(w.commitments)}</td>
                <td className={`p-3 text-right font-medium ${lt(w.closing, f.safety) ? 'text-red-600 dark:text-red-400' : ''}`}>{money(w.closing)}</td>
                <td className={`p-3 text-right ${lt(w.closingConservative, f.safety) ? 'text-red-600 dark:text-red-400' : 'text-gray-500'}`}>
                  {money(w.closingConservative)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900">
        <p className="font-medium">What this assumes / मान्यताएं</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-600 dark:text-gray-400">
          {assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Figure({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${danger ? 'text-red-600 dark:text-red-400' : ''}`}>{value}</p>
    </div>
  )
}
