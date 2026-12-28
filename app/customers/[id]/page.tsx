import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import { Badge } from '@/app/components/ui/Badge'
import { add, d, formatINR, isNegative, isPositive, type Decimal } from '@/lib/money'
import { formatDateOnly } from '@/lib/utils/date'
import { customerPosition } from '@/lib/domain/receivables/position'
import { openInvoiceRows, receiptOnAccount, totalOnAccount } from '@/lib/services/receiptReads'
import { listPromises } from '@/lib/services/promiseService'
import { getCustomerRiskSummary } from '@/lib/services/customerRiskService'
import { getCustomerBehaviour } from '@/lib/services/behaviourService'
import { lagLabel, LOOKBACK_DAYS, type Behaviour } from '@/lib/domain/receivables/behaviour'

const RISK_BADGE = { HIGH: 'danger', MEDIUM: 'warning', LOW: 'success' } as const
const PROMISE_BADGE = { OPEN: 'default', BROKEN: 'danger', KEPT: 'success' } as const

/** One customer at a glance (P2-T7a): what they owe, money on account, risk, promises, receipts. */
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, role, orgId } = await requirePagePermission('customer:view')
  const { id } = await params
  const customer = await db.customer.findUnique({ where: { id } })
  if (!customer) notFound()

  const seesMoney = can(role, 'invoice:view')
  const seesPromises = can(role, 'followup:view')
  const [invoices, onAccount, risk, promises, receipts, behaviour] = await Promise.all([
    seesMoney ? openInvoiceRows(db, id) : Promise.resolve([]),
    seesMoney ? totalOnAccount(db, id) : Promise.resolve(d(0)),
    seesMoney && seesPromises ? getCustomerRiskSummary(orgId, id).then((r) => r[0]) : Promise.resolve(undefined),
    seesPromises ? listPromises(db, { customerId: id }) : Promise.resolve([]),
    seesMoney
      ? db.receipt.findMany({
          where: { customerId: id, isOpening: false },
          orderBy: [{ receivedOn: 'desc' }, { createdAt: 'desc' }],
          take: 10,
          select: { id: true, amount: true, receivedOn: true, method: true, allocations: { select: { amount: true } } },
        })
      : Promise.resolve([]),
    seesMoney && seesPromises ? getCustomerBehaviour(db).then((m) => m.get(id)) : Promise.resolve(undefined),
  ])
  const pos = customerPosition({
    outstanding: invoices.map((i) => i.outstanding),
    onAccount,
    creditLimit: customer.creditLimit,
  })
  const overdue = invoices.filter((i) => i.overdue).reduce<Decimal>((s, i) => add(s, i.outstanding), d(0))

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/customers" className="text-sm text-gray-500 hover:underline">
            ← Customers
          </Link>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{customer.name}</h1>
          <p className="text-sm text-gray-500">
            {[
              customer.gstin && `GSTIN ${customer.gstin}`,
              customer.segment,
              customer.creditTerms !== null && `${customer.creditTerms} days credit`,
              customer.creditLimit !== null && `Limit ${formatINR(customer.creditLimit)}`,
              customer.phone,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {can(role, 'receipt:record') && (
            <Link href={`/receipts/new?customerId=${id}`} className="rounded-lg bg-orange-500 px-3 py-2 font-medium text-white hover:bg-orange-600">
              Record receipt
            </Link>
          )}
          {can(role, 'followup:create') && (
            <Link href={`/promises/new?customerId=${id}`} className="rounded-lg border border-gray-300 px-3 py-2 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
              Log a promise
            </Link>
          )}
          {can(role, 'customer:create') && (
            <Link href={`/customers/${id}/edit`} className="rounded-lg border border-gray-300 px-3 py-2 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
              Edit
            </Link>
          )}
        </div>
      </div>

      {seesMoney && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure label="Owes / बकाया" value={formatINR(pos.owes)} note={pos.overLimit ? 'Over credit limit' : undefined} danger={pos.overLimit} />
          <Figure label="Overdue / देय तिथि पार" value={formatINR(overdue)} danger={isPositive(overdue)} />
          <Figure label="On account / अग्रिम" value={formatINR(pos.onAccount)} note="Received, not yet applied" />
          <Figure
            label="Net / शुद्ध बकाया"
            value={formatINR(pos.net)}
            note={isNegative(pos.net) ? 'Paid ahead' : 'Owes minus on account'}
          />
        </div>
      )}

      {risk && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900">
          <span className="font-medium">Risk / जोखिम</span>
          <Badge variant={RISK_BADGE[risk.risk]}>{risk.risk}</Badge>
          <span className="text-gray-500">
            Oldest overdue {risk.oldestDueDays} days · Broken promises {risk.brokenPromises}
            {risk.brokenPromises + risk.keptPromises > 0 && ` of ${risk.brokenPromises + risk.keptPromises}`} (last 6 months)
          </span>
        </div>
      )}

      {behaviour && <HowTheyPay b={behaviour} segment={customer.segment} />}

      {seesMoney && (
        <Section title="Unpaid invoices / बकाया बिल" empty="Nothing owed." rows={invoices.length}>
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Invoice</th>
              <th className="p-3">Date</th>
              <th className="p-3">Due</th>
              <th className="p-3 text-right">Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((i) => (
              <tr key={i.id} className="border-t border-gray-100 dark:border-gray-800">
                <td className="p-3">
                  <Link href={`/invoices/${i.id}`} className="text-primary hover:underline">
                    {i.invoiceNo}
                  </Link>
                </td>
                <td className="p-3">{i.invoiceDate}</td>
                <td className={`p-3 ${i.overdue ? 'text-red-600 dark:text-red-400' : ''}`}>
                  {i.dueDate}
                  {i.overdue && ' · overdue'}
                </td>
                <td className="p-3 text-right">{i.outstandingLabel}</td>
              </tr>
            ))}
          </tbody>
        </Section>
      )}

      {seesPromises && (
        <Section title="Promises / वादे (last 90 days and open)" empty="No promises logged." rows={promises.length}>
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Promised for</th>
              <th className="p-3 text-right">Promised</th>
              <th className="p-3 text-right">Received in time</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {[...promises].reverse().map((p) => (
              <tr key={p.id} className="border-t border-gray-100 dark:border-gray-800">
                <td className="p-3">{formatDateOnly(p.promisedFor)}</td>
                <td className="p-3 text-right">{formatINR(p.amount)}</td>
                <td className="p-3 text-right">{formatINR(p.kept)}</td>
                <td className="p-3">
                  <Badge variant={PROMISE_BADGE[p.status]}>{p.status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </Section>
      )}

      {seesMoney && (
        <Section title="Recent receipts / हाल की प्राप्तियां" empty="No receipts yet." rows={receipts.length}>
          <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-950">
            <tr>
              <th className="p-3">Received</th>
              <th className="p-3">Method</th>
              <th className="p-3 text-right">Amount</th>
              <th className="p-3 text-right">On account</th>
            </tr>
          </thead>
          <tbody>
            {receipts.map((r: { id: string; amount: Decimal; receivedOn: Date; method: string; allocations: { amount: Decimal }[] }) => {
              const left = receiptOnAccount(r)
              return (
                <tr key={r.id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="p-3">
                    <Link href={`/receipts/${r.id}`} className="text-primary hover:underline">
                      {formatDateOnly(r.receivedOn)}
                    </Link>
                  </td>
                  <td className="p-3">{r.method}</td>
                  <td className="p-3 text-right">{formatINR(r.amount)}</td>
                  <td className="p-3 text-right">{isPositive(left) ? formatINR(left) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </Section>
      )}
    </div>
  )
}

const TREND_TEXT = { WORSENING: 'Paying slower lately', IMPROVING: 'Paying faster lately', STEADY: 'Steady', UNKNOWN: null } as const

/** Payment behaviour (P4-T2): what the forecast assumes about when this customer pays. */
function HowTheyPay({ b, segment }: { b: Behaviour; segment: string | null }) {
  const basis = {
    CUSTOMER: `Based on their ${b.sampleSize} fully paid invoices of the last ${Math.round(LOOKBACK_DAYS / 30)} months.`,
    SEGMENT: `Too few fully paid invoices of their own (${b.sampleSize}): based on all your ${segment?.trim()} customers.`,
    ORG: `Too few fully paid invoices of their own (${b.sampleSize}): based on all your customers.`,
    DEFAULT: `Not enough payment history yet, so this is an assumption until 3 invoices are fully paid.`,
  }[b.source]
  const trend = TREND_TEXT[b.trend]
  const decided = b.promises.kept + b.promises.broken
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm dark:border-gray-800 dark:bg-gray-900">
      <p className="font-medium">How they pay / भुगतान का तरीका</p>
      <p className="mt-1">
        {b.source === 'DEFAULT' ? 'Assumed' : 'Usually'} <strong>{lagLabel(b.medianLag)}</strong> · slow case{' '}
        <strong>{lagLabel(b.p80Lag)}</strong>
        {trend && (
          <>
            {' '}
            · <span className={b.trend === 'WORSENING' ? 'text-red-600 dark:text-red-400' : ''}>{trend}</span>
          </>
        )}
      </p>
      <p className="mt-1 text-gray-500">
        {basis}
        {decided > 0 &&
          ` Logged promises kept ${b.promises.kept} of ${decided} (last 6 months)${b.promises.trusted ? '' : ', too few or too often broken to rely on'}.`}
      </p>
    </div>
  )
}

function Figure({ label, value, note, danger }: { label: string; value: string; note?: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold ${danger ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-gray-100'}`}>{value}</p>
      {note && <p className={`text-xs ${danger ? 'text-red-600 dark:text-red-400' : 'text-gray-500'}`}>{note}</p>}
    </div>
  )
}

function Section({ title, empty, rows, children }: { title: string; empty: string; rows: number; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">{title}</h2>
      {rows === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-500 dark:border-gray-800">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <table className="w-full text-sm">{children}</table>
        </div>
      )}
    </section>
  )
}
