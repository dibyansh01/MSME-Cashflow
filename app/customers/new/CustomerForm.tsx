'use client'

import Link from 'next/link'
import { useActionState, useEffect, useRef } from 'react'
import { createCustomer, updateCustomer, type CustomerFormState } from '../actions'
import { Field, fieldInput as input } from '@/app/components/forms/Field'

/** Values for editing; money as text so no number maths happens in the browser. */
export type CustomerValues = {
  id: string
  name: string
  phone: string | null
  email: string | null
  location: string | null
  creditTerms: number | null
  notes: string | null
  gstin: string | null
  creditLimit: string | null
  segment: string | null
}

/** Add or edit a customer (P2-T4a). */
export default function CustomerForm({ customer, segments = [] }: { customer?: CustomerValues; segments?: string[] }) {
  const [state, formAction, pending] = useActionState<CustomerFormState, FormData>(
    customer ? updateCustomer : createCustomer,
    {}
  )
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.success && !customer) formRef.current?.reset()
  }, [state.success, customer])

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      {customer && <input type="hidden" name="id" value={customer.id} />}
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">
          ✅ Customer saved
        </p>
      )}

      <Field label="Customer name / ग्राहक का नाम *">
        <input name="name" required maxLength={200} defaultValue={customer?.name} className={input} placeholder="ABC Pharma Distributors" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone">
          <input name="phone" defaultValue={customer?.phone ?? ''} className={input} placeholder="9876543210" />
        </Field>
        <Field label="Email">
          <input name="email" type="email" defaultValue={customer?.email ?? ''} className={input} placeholder="accounts@abcpharma.com" />
        </Field>
        <Field label="City / region">
          <input name="location" defaultValue={customer?.location ?? ''} className={input} placeholder="Pune" />
        </Field>
        <Field label="Credit days" hint="Days they get to pay after the invoice date">
          <input name="creditTerms" type="number" min={0} max={3650} defaultValue={customer?.creditTerms ?? ''} className={input} placeholder="30" />
        </Field>
        <Field label="GSTIN" hint="15 characters, from their invoice or GST certificate">
          <input name="gstin" defaultValue={customer?.gstin ?? ''} maxLength={20} className={`${input} uppercase`} placeholder="27AAPFU0939F1ZV" />
        </Field>
        <Field label="Credit limit (₹)" hint="The most they should owe at one time. Shown only; nothing is blocked.">
          <input name="creditLimit" inputMode="decimal" defaultValue={customer?.creditLimit ?? ''} className={input} placeholder="5,00,000" />
        </Field>
        <Field label="Segment" hint="Your own grouping, e.g. Distributor, Retail, Export">
          <input name="segment" list="segments" maxLength={50} defaultValue={customer?.segment ?? ''} className={input} />
          <datalist id="segments">
            {segments.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
      </div>
      <Field label="Notes">
        <textarea name="notes" rows={3} defaultValue={customer?.notes ?? ''} className={input} />
      </Field>

      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="rounded-lg bg-black px-4 py-2 text-white disabled:opacity-60 dark:bg-white dark:text-black">
          {pending ? 'Saving…' : 'Save customer'}
        </button>
        <Link href="/customers" className="rounded-lg border px-4 py-2">
          Back to list
        </Link>
      </div>
    </form>
  )
}
