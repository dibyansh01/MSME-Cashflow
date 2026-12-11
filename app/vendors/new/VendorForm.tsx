'use client'

import Link from 'next/link'
import { useActionState, useEffect, useRef } from 'react'
import { createVendor, updateVendor, type VendorFormState } from '../actions'
import { Field, fieldInput as input } from '@/app/components/forms/Field'

export type VendorValues = {
  id: string
  name: string
  phone: string | null
  email: string | null
  creditTerms: number | null
  notes: string | null
  gstin: string | null
  udyamNumber: string | null
  msmeCategory: string
  hasWrittenAgreement: boolean | null
  agreedCreditDays: number | null
}

/** Add or edit a vendor (P2-T4a). Records facts only; no payment-deadline rule is applied yet. */
export default function VendorForm({ vendor }: { vendor?: VendorValues }) {
  const [state, formAction, pending] = useActionState<VendorFormState, FormData>(vendor ? updateVendor : createVendor, {})
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.success && !vendor) formRef.current?.reset()
  }, [state.success, vendor])
  const agreement = vendor?.hasWrittenAgreement == null ? '' : vendor.hasWrittenAgreement ? 'yes' : 'no'

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      {vendor && <input type="hidden" name="id" value={vendor.id} />}
      {state.error && (
        <p role="alert" className="rounded border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800">
          ⚠ {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">
          ✅ Vendor saved
        </p>
      )}

      <Field label="Vendor name / विक्रेता का नाम *">
        <input name="name" required maxLength={200} defaultValue={vendor?.name} className={input} placeholder="Shree Packaging Works" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone">
          <input name="phone" defaultValue={vendor?.phone ?? ''} className={input} />
        </Field>
        <Field label="Email">
          <input name="email" type="email" defaultValue={vendor?.email ?? ''} className={input} />
        </Field>
        <Field label="Credit days" hint="Days you usually get to pay their bills">
          <input name="creditTerms" type="number" min={0} max={3650} defaultValue={vendor?.creditTerms ?? ''} className={input} placeholder="30" />
        </Field>
        <Field label="GSTIN" hint="15 characters, from their bill or GST certificate">
          <input name="gstin" defaultValue={vendor?.gstin ?? ''} maxLength={20} className={`${input} uppercase`} placeholder="27AAPFU0939F1ZV" />
        </Field>
      </div>

      <fieldset className="space-y-4 rounded-lg border border-gray-200 p-4 dark:border-gray-800">
        <legend className="px-1 text-sm font-medium">MSME details / एमएसएमई जानकारी</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Udyam number" hint="From the vendor's Udyam certificate, e.g. UDYAM-MH-26-0012345">
            <input name="udyamNumber" defaultValue={vendor?.udyamNumber ?? ''} className={`${input} uppercase`} />
          </Field>
          <Field label="Category on the Udyam certificate">
            <select name="msmeCategory" defaultValue={vendor?.msmeCategory ?? 'UNKNOWN'} className={input}>
              <option value="UNKNOWN">Don&apos;t know yet</option>
              <option value="MICRO">Micro</option>
              <option value="SMALL">Small</option>
              <option value="MEDIUM">Medium</option>
              <option value="NONE">Not registered as MSME</option>
            </select>
          </Field>
          <Field label="Written agreement on payment terms?">
            <select name="hasWrittenAgreement" defaultValue={agreement} className={input}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </Field>
          <Field label="Payment days in that agreement" hint="Only if there is a written agreement">
            <input name="agreedCreditDays" type="number" min={0} max={365} defaultValue={vendor?.agreedCreditDays ?? ''} className={input} />
          </Field>
        </div>
      </fieldset>

      <Field label="Notes">
        <textarea name="notes" rows={3} defaultValue={vendor?.notes ?? ''} className={input} />
      </Field>

      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="rounded-lg bg-black px-4 py-2 text-white disabled:opacity-60 dark:bg-white dark:text-black">
          {pending ? 'Saving…' : 'Save vendor'}
        </button>
        <Link href="/vendors" className="rounded-lg border px-4 py-2">
          Back to list
        </Link>
      </div>
    </form>
  )
}
