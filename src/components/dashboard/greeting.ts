import { BUSINESS_TIME_ZONE } from '@/lib/utils/dates'

/** "Good morning, Asha", by the clock in India whatever the machine's own. */
export function getGreeting(name: string | null): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: BUSINESS_TIME_ZONE }).format(new Date()),
  )
  const first = name?.split(' ')[0] ?? 'there'
  if (hour < 12) return `Good morning, ${first}`
  if (hour < 17) return `Good afternoon, ${first}`
  return `Good evening, ${first}`
}

/** "Sunday, 27 December 2026" */
export function longToday(): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: BUSINESS_TIME_ZONE,
  }).format(new Date())
}
