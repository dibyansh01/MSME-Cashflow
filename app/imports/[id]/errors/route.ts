import { authorize } from '@/lib/auth/guard'
import { problemRowsCsv } from '@/lib/services/importReads'

/** Downloads the rows of an import that won't be imported, with the reason, as CSV (P3-T4). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize('data:import')
  if (!auth.ok) return new Response(auth.error, { status: auth.status })
  const { id } = await params
  const csv = await problemRowsCsv(auth.db, id)
  if (csv === null) return new Response('Import not found', { status: 404 })
  return new Response('﻿' + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="import-${id.slice(0, 8)}-rows-to-fix.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
