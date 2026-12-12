// =============================================================================
// Delivery tracking — shared, dependency-free domain logic.
// Used by the deliveries page, dashboard, notifications and the AI assistant so
// that "overdue", "due today" and "this week" mean the same thing everywhere.
// =============================================================================

import { daysBetween, endOfWeek } from './utils/dates'

export const DELIVERY_STATUSES = [
  'Pending',
  'In Production',
  'Ready to Dispatch',
  'Out for Delivery',
  'Delivered',
] as const

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]

export const DEFAULT_DELIVERY_DAYS = 15

export function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return typeof value === 'string' && (DELIVERY_STATUSES as readonly string[]).includes(value)
}

/** Where an order sits relative to today. */
export type DeliveryBucket =
  | 'overdue'
  | 'today'
  | 'this_week'
  | 'later'
  | 'unscheduled'
  | 'delivered'

export const DELIVERY_BUCKET_LABELS: Record<DeliveryBucket, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  this_week: 'Later this week',
  later: 'Upcoming',
  unscheduled: 'No date set',
  delivered: 'Delivered',
}

export function getDeliveryBucket(
  delivery: { delivery_status: string | null; expected_delivery_date: string | null },
  today: string,
): DeliveryBucket {
  if (delivery.delivery_status === 'Delivered') return 'delivered'
  const due = delivery.expected_delivery_date
  if (!due) return 'unscheduled'
  if (due < today) return 'overdue'
  if (due === today) return 'today'
  if (due <= endOfWeek(today)) return 'this_week'
  return 'later'
}

/** Negative = overdue by that many days, 0 = today, positive = days left. */
export function daysUntilDue(expectedDeliveryDate: string, today: string): number {
  return daysBetween(today, expectedDeliveryDate)
}

/** Short human label: "3 days overdue", "Due today", "Due tomorrow", "In 5 days". */
export function dueLabel(expectedDeliveryDate: string | null, today: string): string {
  if (!expectedDeliveryDate) return 'No date set'
  const diff = daysUntilDue(expectedDeliveryDate, today)
  if (diff < -1) return `${-diff} days overdue`
  if (diff === -1) return '1 day overdue'
  if (diff === 0) return 'Due today'
  if (diff === 1) return 'Due tomorrow'
  return `In ${diff} days`
}

export const DELIVERY_STATUS_STYLES: Record<DeliveryStatus, string> = {
  Pending: 'bg-zinc-100 text-zinc-700 ring-zinc-300/50',
  'In Production': 'bg-violet-100 text-violet-700 ring-violet-300/50',
  'Ready to Dispatch': 'bg-blue-100 text-blue-700 ring-blue-300/50',
  'Out for Delivery': 'bg-amber-100 text-amber-700 ring-amber-300/50',
  Delivered: 'bg-emerald-100 text-emerald-700 ring-emerald-300/50',
}
