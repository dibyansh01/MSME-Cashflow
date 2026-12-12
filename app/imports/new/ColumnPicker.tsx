'use client'

import { useState } from 'react'
import type { ColumnsPrompt } from '@/lib/services/importService'

/** P3-T1b: choose the heading row and which column holds what. Fields are named col_<field>. */
const FIELDS = [
  ['party', 'Party name / पार्टी *'],
  ['amount', 'Pending amount / बकाया राशि *'],
  ['ref', 'Bill no.'],
  ['billDate', 'Bill date'],
  ['dueDate', 'Due date'],
  ['overdue', 'Overdue days'],
] as const
type FieldName = (typeof FIELDS)[number][0]

const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26))
const select = 'w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950'

export default function ColumnPicker({ prompt }: { prompt: ColumnsPrompt }) {
  const { rows, guess } = prompt
  const firstFilled = Math.max(0, rows.findIndex((r) => r.filter((c) => c.trim()).length >= 2))
  const [headerRow, setHeaderRow] = useState(guess?.headerRow ?? firstFilled)
  const [cols, setCols] = useState<Partial<Record<FieldName, number>>>(guess?.cols ?? {})
  const header = rows[headerRow] ?? []
  const width = Math.max(...rows.map((r) => r.length), 0)
  const sample = rows.slice(headerRow + 1).find((r) => r.some((c) => c.trim())) ?? []

  return (
    <fieldset className="space-y-3 rounded-lg border border-orange-300 p-3 text-sm dark:border-orange-800">
      <legend className="px-1 font-medium">Choose the columns / कॉलम चुनें</legend>
      <label className="block">
        <span className="text-xs text-gray-500">Row with the column headings</span>
        <select name="col_headerRow" value={headerRow} onChange={(e) => setHeaderRow(Number(e.target.value))} className={select}>
          {rows.map((r, i) => (
            <option key={i} value={i}>
              Row {i + 1}: {r.filter((c) => c.trim()).slice(0, 4).join(' · ') || '(empty)'}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([f, label]) => (
          <label key={f} className="block">
            <span className="text-xs text-gray-500">{label}</span>
            <select
              name={`col_${f}`}
              value={cols[f] ?? ''}
              onChange={(e) => setCols({ ...cols, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}
              className={select}
            >
              <option value="">— not in the file —</option>
              {Array.from({ length: width }, (_, i) => (
                <option key={i} value={i}>
                  {letter(i)}: {header[i]?.trim() || '(no heading)'}
                  {sample[i]?.trim() ? ` — e.g. ${sample[i].trim().slice(0, 30)}` : ''}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs">
          <thead>
            <tr>
              {Array.from({ length: width }, (_, i) => (
                <th key={i} className="border border-gray-200 px-2 py-1 text-left font-medium dark:border-gray-800">
                  {letter(i)}: {header[i] || ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(headerRow + 1, headerRow + 6).map((r, i) => (
              <tr key={i}>
                {Array.from({ length: width }, (_, j) => (
                  <td key={j} className="border border-gray-100 px-2 py-1 whitespace-nowrap text-gray-600 dark:border-gray-800 dark:text-gray-400">
                    {r[j] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="rememberColumns" defaultChecked /> Remember these columns for files with the same headings
      </label>
    </fieldset>
  )
}
