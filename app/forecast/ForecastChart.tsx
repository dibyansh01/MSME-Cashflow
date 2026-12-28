'use client'

import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useTheme } from 'next-themes'

/** Closing balance by week (P4-T3). Display only: amounts arrive as rupee numbers already rounded. */
export function ForecastChart({ data, safety }: { data: { label: string; closing: number; careful: number }[]; safety: number }) {
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const grid = dark ? '#334155' : '#E2E8F0'
  const text = dark ? '#94a3b8' : '#64748B'
  const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`
  const short = (v: number) => {
    const sign = v < 0 ? '−' : ''
    const n = Math.abs(v)
    if (n >= 1e7) return `${sign}₹${(n / 1e7).toFixed(1)}Cr`
    if (n >= 1e5) return `${sign}₹${(n / 1e5).toFixed(1)}L`
    if (n >= 1e3) return `${sign}₹${(n / 1e3).toFixed(0)}k`
    return `${sign}₹${n}`
  }
  return (
    <div className="h-[300px] w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={grid} />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: text, fontSize: 11 }} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: text, fontSize: 11 }} tickFormatter={short} width={56} />
          <Tooltip
            contentStyle={{ backgroundColor: dark ? '#1e293b' : '#fff', border: `1px solid ${grid}`, borderRadius: 8 }}
            labelStyle={{ color: dark ? '#f1f5f9' : '#1E293B', fontWeight: 600 }}
            formatter={(v, name) => [inr(Number(v)), name]}
          />
          <Legend />
          <ReferenceLine y={safety} stroke="#EF4444" strokeDasharray="4 4" />
          <Line type="monotone" dataKey="closing" name="Expected" stroke="#10B981" strokeWidth={3} dot={false} />
          <Line type="monotone" dataKey="careful" name="Careful" stroke="#F59E0B" strokeWidth={2} strokeDasharray="6 3" dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
