'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { authorize } from '@/lib/auth/guard'
import { parseDateOnly, todayIST } from '@/lib/utils/date'
import {
  commitImport,
  discardImport,
  matchParty,
  MAX_IMPORT_BYTES,
  type ColumnsPrompt,
  previewImport,
  rollbackImport,
} from '@/lib/services/importService'
import { commitMessage, matchMessage, rollbackMessage } from './messages'

export type ImportFormState = {
  error?: string
  message?: string
  success?: boolean
  /** Set when the person must choose the columns (P3-T1b): the file's first rows and a guess. */
  columns?: ColumnsPrompt
}

const StartInput = z.object({
  kind: z.enum(['CUSTOMER_OUTSTANDING', 'VENDOR_OUTSTANDING'], { message: 'Choose what the file contains' }),
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date the report was taken'),
  creditDays: z.coerce
    .number({ message: 'Credit days must be a number' })
    .int('Credit days must be a whole number')
    .min(0, 'Credit days: 0 to 365')
    .max(365, 'Credit days: 0 to 365'),
})
const BatchInput = z.object({ batchId: z.string().min(1).max(100) })
const blank = (v: unknown) => v == null || (typeof v === 'string' && !v.trim())
const col = z.preprocess((v) => (blank(v) ? undefined : v), z.coerce.number().int().min(0).max(199).optional())
/** The column picker's fields; `headerRow` empty means "not choosing columns". */
const ColumnsInput = z.object({
  headerRow: z.preprocess((v) => (blank(v) ? undefined : v), z.coerce.number().int().min(0).max(19).optional()),
  party: col,
  amount: col,
  ref: col,
  billDate: col,
  dueDate: col,
  overdue: col,
})

const MatchInput = BatchInput.extend({
  partyKey: z.string().min(1).max(300),
  partyId: z.string().max(100),
})

/** Upload → preview. On success, opens the preview page. */
export async function startImport(_prev: ImportFormState, formData: FormData): Promise<ImportFormState> {
  const auth = await authorize('data:import')
  if (!auth.ok) return { error: auth.error }

  const parsed = StartInput.safeParse({
    kind: formData.get('kind'),
    asOf: formData.get('asOf'),
    creditDays: formData.get('creditDays') || 30,
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form' }
  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'Choose a file to upload.' }
  if (file.size > MAX_IMPORT_BYTES) return { error: 'The file is larger than 5 MB.' }
  if (!/\.(xlsx|csv)$/i.test(file.name)) return { error: 'Upload an .xlsx or .csv file. Old .xls files: open and save as .xlsx first.' }
  const asOf = parseDateOnly(parsed.data.asOf)
  if (!asOf || asOf > todayIST()) return { error: 'The report date can’t be in the future.' }
  const picked = ColumnsInput.safeParse(
    Object.fromEntries(['headerRow', 'party', 'amount', 'ref', 'billDate', 'dueDate', 'overdue'].map((k) => [k, formData.get(`col_${k}`)]))
  )
  if (!picked.success) return { error: 'Choose the columns again.' }
  const { headerRow, ...cols } = picked.data
  const columns = headerRow === undefined ? undefined : { headerRow, cols }

  const result = await previewImport(auth.db, {
    orgId: auth.orgId,
    actorId: auth.session.user.id,
    kind: parsed.data.kind,
    fileName: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
    asOf,
    defaultCreditDays: parsed.data.creditDays,
    columns,
    rememberColumns: formData.get('rememberColumns') === 'on',
    chooseColumns: formData.get('chooseColumns') === '1',
  })
  if (!result.ok) return { error: result.error, columns: result.chooseColumns }
  revalidatePath('/imports')
  redirect(`/imports/${result.batchId}${result.columnsFrom === 'saved' ? '?columns=saved' : ''}`)
}

export async function commitImportAction(_prev: ImportFormState, formData: FormData): Promise<ImportFormState> {
  const auth = await authorize('data:import')
  if (!auth.ok) return { error: auth.error }
  const parsed = BatchInput.safeParse({ batchId: formData.get('batchId') })
  if (!parsed.success) return { error: 'Import not found.' }
  const r = await commitImport(auth.orgId, auth.session.user.id, parsed.data.batchId)
  if (r.ok) {
    revalidatePath('/imports')
    revalidatePath(`/imports/${parsed.data.batchId}`)
    revalidatePath('/invoices')
    revalidatePath('/vendor-invoices')
    revalidatePath('/dashboard')
  }
  return r.ok ? { success: true, message: commitMessage(r) } : { error: commitMessage(r) }
}

export async function rollbackImportAction(_prev: ImportFormState, formData: FormData): Promise<ImportFormState> {
  const auth = await authorize('data:import')
  if (!auth.ok) return { error: auth.error }
  const parsed = BatchInput.safeParse({ batchId: formData.get('batchId') })
  if (!parsed.success) return { error: 'Import not found.' }
  if (formData.get('confirm') !== 'on') return { error: 'Tick the box to confirm you want to remove these bills.' }
  const r = await rollbackImport(auth.orgId, auth.session.user.id, parsed.data.batchId)
  if (r.ok) {
    revalidatePath('/imports')
    revalidatePath(`/imports/${parsed.data.batchId}`)
    revalidatePath('/invoices')
    revalidatePath('/vendor-invoices')
    revalidatePath('/dashboard')
  }
  return r.ok ? { success: true, message: rollbackMessage(r) } : { error: rollbackMessage(r) }
}

export async function discardImportAction(_prev: ImportFormState, formData: FormData): Promise<ImportFormState> {
  const auth = await authorize('data:import')
  if (!auth.ok) return { error: auth.error }
  const parsed = BatchInput.safeParse({ batchId: formData.get('batchId') })
  if (!parsed.success) return { error: 'Import not found.' }
  const done = await discardImport(auth.orgId, parsed.data.batchId)
  revalidatePath('/imports')
  revalidatePath(`/imports/${parsed.data.batchId}`)
  return done ? { success: true, message: 'Preview discarded. Nothing was imported.' } : { error: 'This import was already committed or discarded.' }
}

/** P3-T3: a new name in the file is an existing customer/vendor (partyId), or really new (''). */
export async function matchPartyAction(_prev: ImportFormState, formData: FormData): Promise<ImportFormState> {
  const auth = await authorize('data:import')
  if (!auth.ok) return { error: auth.error }
  const parsed = MatchInput.safeParse({
    batchId: formData.get('batchId'),
    partyKey: formData.get('partyKey'),
    partyId: formData.get('partyId') ?? '',
  })
  if (!parsed.success) return { error: 'Choose an option and try again.' }
  const { batchId, partyKey, partyId } = parsed.data
  const r = await matchParty(auth.orgId, batchId, partyKey, partyId || null)
  if (r.ok) revalidatePath(`/imports/${batchId}`)
  return r.ok ? { success: true, message: matchMessage(r) } : { error: matchMessage(r) }
}
