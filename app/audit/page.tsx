import { requirePagePermission } from '@/lib/auth/guard'
import { Pagination } from '@/app/components/ui/Pagination'
import { Badge } from '@/app/components/ui/Badge'
import { Filter } from '@/app/components/ui/Filter'
import { AUDITED_ENTITIES, diffAudit, type AuditJson, type AuditedEntity } from '@/lib/audit'
import { findMemberNames } from '@/lib/db/users'
import { formatDateTimeIST } from '@/lib/utils/date'
import { formatINR } from '@/lib/money'

const ENTITY_LABELS: Record<AuditedEntity, string> = {
  Invoice: 'Sales invoice',
  PaymentEntry: 'Payment received (old)',
  Receipt: 'Receipt',
  ReceiptAllocation: 'Receipt applied to invoice',
  Adjustment: 'Invoice adjustment',
  CreditNote: 'Credit note',
  PaymentPromise: 'Payment promise',
  ImportBatch: 'Import',
  BankBalanceSnapshot: 'Bank balance',
  Commitment: 'Commitment',
  Customer: 'Customer',
  Vendor: 'Vendor',
  VendorInvoice: 'Vendor bill',
  VendorPayment: 'Vendor payment',
  Expense: 'Expense',
  Membership: 'Team member',
}

const ACTION_LABELS = { CREATE: 'Added', UPDATE: 'Changed', DELETE: 'Deleted' } as const

type AuditRow = {
  id: string
  actorId: string
  entity: string
  action: keyof typeof ACTION_LABELS
  before: AuditJson
  after: AuditJson
  at: Date
}

const MONEY_FIELDS = new Set([
  'invoiceAmount',
  'gstAmount',
  'paidAmount',
  'outstandingAmount',
  'amount',
  'creditLimit',
])

const FIELD_LABELS: Record<string, string> = {
  role: 'Role',
  invoiceNo: 'Invoice no.',
  invoiceAmount: 'Amount',
  gstAmount: 'GST',
  paidAmount: 'Paid',
  outstandingAmount: 'Outstanding',
  amount: 'Amount',
  status: 'Status',
  method: 'Mode',
  paymentMode: 'Mode',
  dueDate: 'Due date',
  receivedOn: 'Received on',
  type: 'Type',
  adjustedOn: 'Date',
  creditNoteNo: 'Credit note no.',
  issuedOn: 'Issued on',
  name: 'Name',
  promisedFor: 'Promised for',
  madeOn: 'Made on',
  gstin: 'GSTIN',
  creditLimit: 'Credit limit',
  creditTerms: 'Credit days',
  segment: 'Segment',
  udyamNumber: 'Udyam no.',
  msmeCategory: 'MSME category',
  hasWrittenAgreement: 'Written agreement',
  agreedCreditDays: 'Agreed days',
}

function show(field: string, value: AuditJson | undefined): string {
  if (value === undefined || value === null || value === '') return '—'
  if (MONEY_FIELDS.has(field) && typeof value === 'string') return formatINR(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Read-only history of money changes (P1-T6). Owner only. */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; entity?: string }>
}) {
  const { db, orgId } = await requirePagePermission('audit:view')

  const { page, entity } = await searchParams
  const currentPage = Math.max(1, Number(page || '1') || 1)
  const pageSize = 25
  const entityFilter = (AUDITED_ENTITIES as readonly string[]).includes(entity ?? '')
    ? entity
    : undefined
  const where = entityFilter ? { entity: entityFilter } : {}

  const [rows, total, names]: [AuditRow[], number, Map<string, string>] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { at: 'desc' },
      skip: (currentPage - 1) * pageSize,
      take: pageSize,
    }),
    db.auditLog.count({ where }),
    findMemberNames(orgId),
  ])
  const totalPages = Math.ceil(total / pageSize)

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">Audit log</h1>
          <p className="text-sm text-muted-foreground">
            Every change to invoices, payments, vendor bills and expenses: who, when, and what
            changed. Entries can&apos;t be edited or deleted.
          </p>
        </div>
        <Filter
          paramName="entity"
          label="Record type"
          options={AUDITED_ENTITIES.map((e) => ({ label: ENTITY_LABELS[e], value: e }))}
        />
      </div>

      <div className="rounded-lg border bg-card text-card-foreground shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-secondary/50 border-b">
            <tr>
              <th className="text-left p-3 font-medium text-muted-foreground">When (IST)</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Who</th>
              <th className="text-left p-3 font-medium text-muted-foreground">What</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="p-6 text-center text-muted-foreground">
                  No changes recorded yet. New invoices, payments, vendor bills and expenses will
                  appear here.
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const changes = diffAudit(r.before, r.after).filter(
                (c) => r.action !== 'CREATE' || c.field in FIELD_LABELS
              )
              return (
                <tr key={r.id} className="align-top hover:bg-muted/50 transition-colors">
                  <td className="p-3 whitespace-nowrap">{formatDateTimeIST(r.at)}</td>
                  <td className="p-3">{names.get(r.actorId) ?? 'Former member'}</td>
                  <td className="p-3 whitespace-nowrap">
                    <Badge variant="secondary">{ACTION_LABELS[r.action]}</Badge>{' '}
                    {ENTITY_LABELS[r.entity as AuditedEntity] ?? r.entity}
                  </td>
                  <td className="p-3">
                    <ul className="space-y-0.5">
                      {changes.slice(0, 6).map((c) => (
                        <li key={c.field}>
                          <span className="text-muted-foreground">
                            {FIELD_LABELS[c.field] ?? c.field}:
                          </span>{' '}
                          {r.action === 'CREATE'
                            ? show(c.field, c.to)
                            : `${show(c.field, c.from)} → ${show(c.field, c.to)}`}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4">
        <Pagination currentPage={currentPage} totalPages={totalPages} />
      </div>
    </div>
  )
}
