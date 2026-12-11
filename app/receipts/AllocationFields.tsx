'use client'

import { useState } from 'react'
import type { OpenInvoiceRow } from '@/lib/services/receiptReads'

const input =
  'w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

/**
 * How the money is applied: oldest invoices first (worked out on the server), amounts typed per
 * invoice, or (for a new receipt) all kept on account as an advance.
 */
export default function AllocationFields({
  invoices,
  allowOnAccount,
}: {
  invoices: OpenInvoiceRow[]
  allowOnAccount: boolean
}) {
  const [mode, setMode] = useState(invoices.length === 0 && allowOnAccount ? 'ON_ACCOUNT' : 'OLDEST_FIRST')
  const choices = [
    { value: 'OLDEST_FIRST', label: 'Oldest invoices first (recommended) / सबसे पुराने बिल पहले', disabled: invoices.length === 0 },
    { value: 'MANUAL', label: 'I will enter the amount for each invoice / हर बिल की राशि खुद भरें', disabled: invoices.length === 0 },
    ...(allowOnAccount
      ? [{ value: 'ON_ACCOUNT', label: 'Keep it all on account (advance) / पूरा एडवांस में रखें', disabled: false }]
      : []),
  ]

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-medium">Apply the money to / राशि कहाँ लगाएँ</legend>
      {choices.map((c) => (
        <label key={c.value} className={`flex items-center gap-2 text-sm ${c.disabled ? 'opacity-50' : ''}`}>
          <input
            type="radio"
            name="mode"
            value={c.value}
            checked={mode === c.value}
            disabled={c.disabled}
            onChange={() => setMode(c.value)}
          />
          {c.label}
        </label>
      ))}
      {invoices.length === 0 && (
        <p className="text-sm text-gray-500">This customer has no unpaid invoices.</p>
      )}
      {mode === 'OLDEST_FIRST' && invoices.length > 0 && (
        <p className="text-xs text-gray-500">
          The money pays the invoice that was due first, then the next. Anything left over stays on account.
        </p>
      )}

      {invoices.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-900">
              <tr>
                <th className="p-2">Invoice</th>
                <th className="p-2">Due</th>
                <th className="p-2 text-right">Outstanding</th>
                {mode === 'MANUAL' && <th className="p-2 text-right">Apply (₹)</th>}
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="p-2">
                    {inv.invoiceNo}
                    <div className="text-xs text-gray-500">{inv.invoiceDate}</div>
                  </td>
                  <td className={`p-2 ${inv.overdue ? 'text-red-600' : ''}`}>
                    {inv.dueDate}
                    {inv.overdue && <div className="text-xs">Overdue</div>}
                  </td>
                  <td className="p-2 text-right">{inv.outstandingLabel}</td>
                  {mode === 'MANUAL' && (
                    <td className="p-2">
                      <input
                        name={`alloc:${inv.id}`}
                        inputMode="decimal"
                        aria-label={`Amount for invoice ${inv.invoiceNo}`}
                        placeholder={inv.outstanding}
                        className={`${input} min-w-24 text-right`}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mode === 'MANUAL' && (
        <p className="text-xs text-gray-500">Leave a box empty to skip that invoice. Whatever is not applied stays on account.</p>
      )}
    </fieldset>
  )
}
