/**
 * Calculates the date for today and a future date N days from now.
 * @param {number} n - Number of days to look ahead
 * @returns {Object} Object containing `now` (current date) and `future` (date N days from now)
 */
export function getNextNDays(n: number) {
  const now = new Date()
  const future = new Date()
  future.setDate(now.getDate() + n)

  return { now, future }
}

export type DateRangePreset = 'this_month' | 'last_month' | 'last_30_days' | 'last_90_days' | 'this_year' | 'next_month' | 'this_week'

export function getDateRangeFromPreset(preset: string): { startDate: Date; endDate: Date } | null {
  const now = new Date()
  let startDate = new Date()
  let endDate = new Date() // Default end date usually varies

  switch (preset) {
    case 'this_month':
      startDate = new Date(now.getFullYear(), now.getMonth(), 1)
      endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      break
    case 'last_month':
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      endDate = new Date(now.getFullYear(), now.getMonth(), 0)
      break
    case 'last_30_days':
      startDate.setDate(now.getDate() - 30)
      endDate = new Date() // Up to now
      break
    case 'last_90_days':
      startDate.setDate(now.getDate() - 90)
      endDate = new Date()
      break
    case 'this_year':
      startDate = new Date(now.getFullYear(), 0, 1)
      endDate = new Date(now.getFullYear(), 11, 31)
      break
    case 'next_month':
      // useful for "Due Date"
      startDate = new Date(now.getFullYear(), now.getMonth() + 1, 1)
      endDate = new Date(now.getFullYear(), now.getMonth() + 2, 0)
      break
    case 'this_week':
      const day = now.getDay()
      const diff = now.getDate() - day + (day === 0 ? -6 : 1) // adjust when day is sunday
      startDate = new Date(now.setDate(diff))
      endDate = new Date(now.setDate(startDate.getDate() + 6))
      break
    default:
      return null
  }

  // Normalize times
  startDate.setHours(0, 0, 0, 0)
  endDate.setHours(23, 59, 59, 999)

  return { startDate, endDate }
}

const IST_DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
})

/** Formats a UTC timestamp for display in India time, e.g. "05 Dec 2026, 02:30 pm". */
export function formatDateTimeIST(date: Date): string {
  return IST_DATE_TIME.format(date)
}

// ---------------------------------------------------------------------------
// Calendar dates (no time of day). Represented as a Date at 00:00 UTC so that
// day arithmetic never crosses a timezone boundary. "Today" is the India date.
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function utcDay(y: number, m: number, d: number): Date | null {
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? date
    : null
}

/** Today's calendar date in India (Asia/Kolkata), at 00:00 UTC. */
export function todayIST(now: Date = new Date()): Date {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
    .format(now)
    .split('-')
    .map(Number)
  return utcDay(y, m, d) as Date
}

/**
 * Parses a calendar date as Indian exports write it: `dd-mm-yyyy`, `dd/mm/yyyy`, `dd.mm.yy`,
 * `1-Apr-26`, `01-Apr-2026` (Tally), or ISO `yyyy-mm-dd`. Two-digit years are 20yy.
 * Returns null for anything else (never guesses mm/dd).
 */
export function parseDateOnly(value: string): Date | null {
  const s = value.trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return utcDay(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/)
  if (m) return utcDay(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1])
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{2}|\d{4})$/)
  if (m) {
    const month = MONTHS.indexOf(m[2].toLowerCase()) + 1
    if (month === 0) return null
    return utcDay(m[3].length === 2 ? 2000 + +m[3] : +m[3], month, +m[1])
  }
  return null
}

/** Calendar date from a spreadsheet Date cell (ExcelJS gives 00:00 UTC for date cells). */
export function dateOnlyFromCell(value: Date): Date {
  return utcDay(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate()) as Date
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS)
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function diffDays(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS)
}

/** The Monday on or before the given calendar date. */
export function mondayOf(date: Date): Date {
  return addDays(date, -((date.getUTCDay() + 6) % 7))
}

/** "07 Dec 2026" */
export function formatDateOnly(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}
