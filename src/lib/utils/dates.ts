// =============================================================================
// Date helpers for business logic.
//
// The business runs on India time, but the server (Vercel) runs in UTC. Every
// "today / this week / overdue" decision therefore goes through these helpers,
// which work on plain YYYY-MM-DD strings in Asia/Kolkata. Keep this file free
// of imports so it can be unit-tested with `node --test`.
// =============================================================================

export const BUSINESS_TIME_ZONE = 'Asia/Kolkata'

/** Today's date in India as YYYY-MM-DD. */
export function todayIST(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Minutes since midnight in India. */
export function minutesOfDayIST(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return read('hour') * 60 + read('minute')
}

/** True when `now` is past the shop's clock-in time ("HH:MM", India time; 09:30 if not set). */
export function isLateClockIn(now: Date, clockInTime: string | null | undefined): boolean {
  const match = /^(\d{1,2}):(\d{2})/.exec(clockInTime ?? '')
  const limit = match ? Number(match[1]) * 60 + Number(match[2]) : 9 * 60 + 30
  return minutesOfDayIST(now) > limit
}

/** Calendar date in India (YYYY-MM-DD) for an ISO timestamp. */
export function toISTDate(timestamp: string | Date): string {
  return todayIST(typeof timestamp === 'string' ? new Date(timestamp) : timestamp)
}

function parseDay(day: string): Date {
  // Noon UTC keeps the arithmetic clear of any DST / offset edge.
  return new Date(`${day.slice(0, 10)}T12:00:00Z`)
}

function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(day: string, days: number): string {
  const d = parseDay(day)
  d.setUTCDate(d.getUTCDate() + days)
  return formatDay(d)
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000)
}

/** 0 = Sunday … 6 = Saturday */
export function dayOfWeek(day: string): number {
  return parseDay(day).getUTCDay()
}

/** Adds working days. Sundays are not counted (the showroom works Mon–Sat). */
export function addWorkingDays(day: string, workingDays: number): string {
  if (!Number.isFinite(workingDays) || workingDays <= 0) return day.slice(0, 10)
  let current = day.slice(0, 10)
  let added = 0
  while (added < workingDays) {
    current = addDays(current, 1)
    if (dayOfWeek(current) !== 0) added += 1
  }
  return current
}

/** Monday of the week containing `day`. */
export function startOfWeek(day: string): string {
  const dow = dayOfWeek(day)
  return addDays(day, dow === 0 ? -6 : 1 - dow)
}

/** Sunday of the week containing `day`. */
export function endOfWeek(day: string): string {
  return addDays(startOfWeek(day), 6)
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`
}

export function endOfMonth(day: string): string {
  const [year, month] = day.split('-').map(Number)
  // Day 0 of the next month is the last day of this month.
  return formatDay(new Date(Date.UTC(year, month, 0, 12)))
}

/** Indian financial year label (April–March) for a date, e.g. "26-27". */
export function financialYearLabel(day: string): string {
  const [year, month] = day.split('-').map(Number)
  const start = month >= 4 ? year : year - 1
  const two = (n: number) => String(n % 100).padStart(2, '0')
  return `${two(start)}-${two(start + 1)}`
}

/** First day of the Indian financial year containing `day`. */
export function startOfFinancialYear(day: string): string {
  const [year, month] = day.split('-').map(Number)
  return `${month >= 4 ? year : year - 1}-04-01`
}

/**
 * UTC instant at which a given India calendar day starts. Use for filtering
 * TIMESTAMPTZ columns: `.gte(col, istDayStart(from)).lt(col, istDayStart(addDays(to, 1)))`
 */
export function istDayStart(day: string): string {
  return new Date(`${day.slice(0, 10)}T00:00:00+05:30`).toISOString()
}

/** "12 Dec 2026" */
export function formatDay12(day: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parseDay(day))
}

/** "Sat, 12 Dec" */
export function formatDayShort(day: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(parseDay(day))
}

/** "29/05/2026" — the format used on printed quotations. */
export function formatDaySlash(day: string): string {
  const [y, m, d] = day.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

/** True for a real calendar day written as YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** "29/05/2026" → "2026-05-29"; null when it is not a complete, real date of this century. */
export function parseDaySlash(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(20\d{2})$/.exec(text)
  const day = match ? `${match[3]}-${match[2]}-${match[1]}` : null
  return isDay(day) ? day : null
}

/** What a dd/mm/yyyy box shows after a key press: puts the slashes in while typing, and leaves deleting alone. */
export function typeDaySlash(raw: string, before = ''): string {
  if (isDay(raw.trim())) return formatDaySlash(raw.trim()) // a pasted 2026-05-29
  const tidy = raw.replace(/[.\-\s]+/g, '/').replace(/[^\d/]/g, '')
  if (raw.length < before.length) return tidy.slice(0, 10)
  // "5/1/2027": a single digit followed by a slash gets its zero.
  const digits = tidy.replace(/(^|\/)(\d)(?=\/)/g, (_match, start: string, digit: string) => `${start}0${digit}`).replace(/\//g, '').slice(0, 8)
  return digits.slice(0, 2) + (digits.length >= 2 ? '/' : '') + digits.slice(2, 4) + (digits.length >= 4 ? '/' : '') + digits.slice(4)
}

/** On leaving the box: "05/01/27" → "05/01/2027". */
export function finishDaySlash(text: string): string {
  return text.replace(/^(\d{2}\/\d{2}\/)(\d{2})$/, (_match, start: string, year: string) => `${start}20${year}`).replace(/^\/+$/, '')
}
