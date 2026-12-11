import { requirePagePermission } from '@/lib/auth/guard'
import { can } from '@/lib/auth/permissions'
import Link from 'next/link'
import { Pagination } from '@/app/components/ui/Pagination'
import { Search } from '@/app/components/ui/Search'
import { Badge } from '@/app/components/ui/Badge'
import { ExportButton } from '@/app/components/ui/ExportButton'
import { FilterPopover } from '@/app/components/ui/FilterPopover'
import { Filter } from '@/app/components/ui/Filter'
import { ActiveFilters } from '@/app/components/ui/ActiveFilters'
import {
  add,
  isPositive,
  zero,
} from '@/lib/money'
import { todayIST } from '@/lib/utils/date'
import { isOverdue as isBillOverdue } from '@/lib/domain/receivables/aging'

/** P2-T4a: category as on the vendor's Udyam certificate. */
const MSME_LABEL: Record<string, string> = { MICRO: 'Micro', SMALL: 'Small', MEDIUM: 'Medium', NONE: 'Not MSME' }

/**
 * Vendors List Page.
 * Displays a list of all vendors with contact details and status.
 * Supports server-side pagination, search, and filtering.
 */
export default async function VendorsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    q?: string;
    creditTerms?: string;
    status?: string;
  }>
}) {
  const auth = await requirePagePermission('vendor:view')

  const { db } = auth

  const { page, q, creditTerms, status } = await searchParams
  const currentPage = Number(page || '1')
  const pageSize = 10
  const query = q || ''

  // Build Where Clause
  const whereClause: any = {
    AND: []
  }

  if (query) {
    whereClause.AND.push({
      OR: [
        { name: { contains: query, mode: 'insensitive' } },
        { email: { contains: query, mode: 'insensitive' } },
        { phone: { contains: query, mode: 'insensitive' } },
      ],
    })
  }

  if (creditTerms) {
    whereClause.AND.push({
      creditTerms: Number(creditTerms)
    })
  }

  // Status Filter Logic
  if (status) {
    const today = todayIST()

    if (status === 'OVERDUE') {
      whereClause.AND.push({
        invoices: {
          some: {
            outstandingAmount: { gt: 0 },
            dueDate: { lt: today }
          }
        }
      })
    } else if (status === 'PENDING') {
      whereClause.AND.push({
        invoices: {
          some: {
            outstandingAmount: { gt: 0 }
          }
        }
      })
    } else if (status === 'PAID') {
      whereClause.AND.push({
        invoices: {
          some: {},
          every: {
            outstandingAmount: 0
          }
        }
      })
    } else if (status === 'NEW') {
      whereClause.AND.push({
        invoices: {
          none: {}
        }
      })
    }
  }

  // Parallel fetch: data + count + options
  const [vendors, totalCount, creditTermsData] = await Promise.all([
    db.vendor.findMany({
      where: whereClause,
      include: {
        invoices: {
          select: {
            dueDate: true,
            outstandingAmount: true,
            status: true,
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      skip: (currentPage - 1) * pageSize,
      take: pageSize,
    }),
    db.vendor.count({ where: whereClause }),
    db.vendor.findMany({
      select: { creditTerms: true },
      where: { creditTerms: { not: null } },
      distinct: ['creditTerms'],
      orderBy: { creditTerms: 'asc' }
    })
  ])

  const totalPages = Math.ceil(totalCount / pageSize)

  const creditTermsOptions = creditTermsData
    .map((v: any) => v.creditTerms)
    .filter((ct: number | null): ct is number => ct !== null)
    .map((ct: number) => ({ label: `${ct} Days`, value: ct.toString() }))

  const statusOptions = [
    { label: 'Overdue', value: 'OVERDUE' },
    { label: 'Pending', value: 'PENDING' },
    { label: 'Paid', value: 'PAID' },
    { label: 'New', value: 'NEW' },
  ]

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <h1 className="text-2xl font-bold">Vendors</h1>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <Search placeholder="Search vendors..." />

          <FilterPopover filterKeys={['status', 'creditTerms']}>
            <Filter
              paramName="status"
              label="Status"
              options={statusOptions}
            />
            {creditTermsOptions.length > 0 && (
              <Filter
                paramName="creditTerms"
                label="Credit Terms"
                options={creditTermsOptions}
              />
            )}
          </FilterPopover>

          {can(auth.role, 'export:vendors') && <ExportButton entity="vendors" />}
          {can(auth.role, 'vendor:create') && (
            <Link
              href="/vendors/new"
              className="flex-shrink-0 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors text-sm font-medium"
            >
              + New
            </Link>
          )}
        </div>
      </div>

      <div className="mb-4">
        <ActiveFilters
          filters={[
            { key: 'status', label: 'Status' },
            { key: 'creditTerms', label: 'Credit Terms' }
          ]}
        />
      </div>

      <div className="rounded-lg border bg-card text-card-foreground shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-secondary/50 border-b">
            <tr>
              <th className="text-left p-3 font-medium text-muted-foreground">Name</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Status</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Phone</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Email</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Credit Terms</th>
              <th className="text-left p-3 font-medium text-muted-foreground">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {vendors.map((v: any) => (
              <tr key={v.id} className="hover:bg-muted/50 transition-colors">
                <td className="p-3 font-medium">
                  <Link
                    href={`/vendor-invoices?q=${encodeURIComponent(v.name)}`}
                    className="text-primary hover:underline"
                  >
                    {v.name}
                  </Link>
                  {(v.gstin || v.msmeCategory !== 'UNKNOWN') && (
                    <div className="text-xs font-normal text-muted-foreground">
                      {[v.gstin, MSME_LABEL[v.msmeCategory]].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  {can(auth.role, 'vendor:create') && (
                    <Link href={`/vendors/${v.id}/edit`} className="text-xs font-normal text-muted-foreground hover:underline">
                      Edit
                    </Link>
                  )}
                </td>
                <td className="p-3">
                  {(() => {
                    const vendorInvoices = v.invoices || []
                    const hasInvoices = vendorInvoices.length > 0

                    if (!hasInvoices) {
                      return <Badge variant="secondary">New</Badge>
                    }

                    const today = todayIST()

                    const hasOverdue = vendorInvoices.some(
                      (inv: any) => isBillOverdue({ outstanding: inv.outstandingAmount, dueDate: inv.dueDate }, today)
                    )

                    if (hasOverdue) {
                      return <Badge variant="danger">Overdue</Badge>
                    }

                    const totalOutstanding = vendorInvoices.reduce(
                      (sum: any, inv: any) => add(sum, inv.outstandingAmount),
                      zero()
                    )

                    if (isPositive(totalOutstanding)) {
                      return <Badge variant="warning">Pending</Badge>
                    }

                    return <Badge variant="success">Paid</Badge>
                  })()}
                </td>
                <td className="p-3">{v.phone || '-'}</td>
                <td className="p-3">{v.email || '-'}</td>
                <td className="p-3">
                  {v.creditTerms ? `${v.creditTerms} days` : '-'}
                </td>
                <td className="p-3">
                  {new Date(v.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
            {vendors.length === 0 && (
              <tr>
                <td className="p-8 text-center text-muted-foreground" colSpan={6}>
                  No vendors found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} />
    </div>
  )
}