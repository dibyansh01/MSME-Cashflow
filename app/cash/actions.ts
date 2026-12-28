'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { authorize } from '@/lib/auth/guard'
import { formatINR, parseAmountInput, MAX_STORED_AMOUNT, lte } from '@/lib/money'
import { parseDateOnly } from '@/lib/utils/date'
import {
  COMMITMENT_KINDS,
  createCommitment,
  FREQUENCIES,
  recordBalance,
  removeBalance,
  updateCommitment,
} from '@/lib/services/cashService'
import { COMMITMENT_ERROR } from './messages'

export type CashFormState = { error?: string; success?: boolean; message?: string }

const ISO = /^\d{4}-\d{2}-\d{2}$/
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null))

const BalanceInput = z.object({
  accountLabel: z.string().trim().min(1, 'Name the bank account, like “HDFC current”').max(60, 'Keep the account name under 60 characters'),
  asOf: z.string().regex(ISO, 'Choose the date of the balance'),
  balance: z.string().trim().min(1, 'Enter the balance'),
  overdrawn: z.literal('on').optional(),
  note: optionalText(200),
})

/** Enter what the bank shows (P4-T1). A correction is simply a newer entry. */
export async function addBalance(_prev: CashFormState, formData: FormData): Promise<CashFormState> {
  const auth = await authorize('cash:manage')
  if (!auth.ok) return { error: auth.error }
  const parsed = BalanceInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  // The amount box takes a plain figure; "overdrawn" makes it negative (cash credit / OD in use).
  const amount = parseAmountInput(parsed.data.balance)
  if (!amount) return { error: 'Enter a valid amount, like 4,20,000 (at most 2 decimals).' }
  const balance = parsed.data.overdrawn ? amount.negated() : amount
  const asOf = parseDateOnly(parsed.data.asOf)
  if (!asOf) return { error: 'Check the date.' }
  const r = await recordBalance(auth.orgId, auth.session.user.id, {
    accountLabel: parsed.data.accountLabel,
    asOf,
    balance,
    note: parsed.data.note,
  })
  if (!r.ok) return { error: r.error === 'FUTURE_DATE' ? 'The balance date can’t be in the future.' : 'Name the bank account.' }
  revalidatePath('/cash')
  return { success: true, message: `Saved: ${parsed.data.accountLabel.trim()} ${formatINR(balance)}.` }
}

export async function removeBalanceAction(_prev: CashFormState, formData: FormData): Promise<CashFormState> {
  const auth = await authorize('cash:manage')
  if (!auth.ok) return { error: auth.error }
  const id = z.string().min(1).max(100).safeParse(formData.get('id'))
  if (!id.success) return { error: 'Entry not found.' }
  const done = await removeBalance(auth.orgId, auth.session.user.id, id.data)
  revalidatePath('/cash')
  return done ? { success: true, message: 'Entry removed.' } : { error: 'Entry not found. Reload the page.' }
}

const CommitmentInput = z.object({
  id: optionalText(100),
  label: z.string().trim().min(1, 'Give it a name, like “Factory rent”').max(100, 'Keep the name under 100 characters'),
  kind: z.enum(COMMITMENT_KINDS as [string, ...string[]], { message: 'Choose what it is for' }),
  amount: z.string().trim().min(1, 'Enter the amount'),
  frequency: z.enum(FREQUENCIES as [string, ...string[]], { message: 'Choose how often it is paid' }),
  firstDueOn: z.string().regex(ISO, 'Choose the first due date'),
  endsOn: z.union([z.literal(''), z.string().regex(ISO, 'Check the end date')]).optional(),
  active: z.enum(['on', 'off']).optional(),
  notes: optionalText(500),
})

/** Add or edit a commitment (salary, rent, EMI, GST/TDS payment). Owner, Accounts. */
export async function saveCommitment(_prev: CashFormState, formData: FormData): Promise<CashFormState> {
  const auth = await authorize('cash:manage')
  if (!auth.ok) return { error: auth.error }
  const parsed = CommitmentInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the details' }
  const amount = parseAmountInput(parsed.data.amount)
  if (!amount || !lte(amount, MAX_STORED_AMOUNT)) return { error: 'Enter a valid amount, like 50,000 (at most 2 decimals).' }
  const firstDueOn = parseDateOnly(parsed.data.firstDueOn)
  const endsOn = parsed.data.endsOn ? parseDateOnly(parsed.data.endsOn) : null
  if (!firstDueOn || (parsed.data.endsOn && !endsOn)) return { error: 'Check the dates.' }
  const input = {
    label: parsed.data.label,
    kind: parsed.data.kind as (typeof COMMITMENT_KINDS)[number],
    amount,
    frequency: parsed.data.frequency as (typeof FREQUENCIES)[number],
    firstDueOn,
    endsOn,
    notes: parsed.data.notes,
  }
  const r = parsed.data.id
    ? await updateCommitment(auth.orgId, auth.session.user.id, parsed.data.id, { ...input, active: parsed.data.active !== 'off' })
    : await createCommitment(auth.orgId, auth.session.user.id, input)
  if (!r.ok) return { error: COMMITMENT_ERROR[r.error] ?? 'Please check the details.' }
  revalidatePath('/cash')
  redirect('/cash')
}
