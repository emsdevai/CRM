import { cn } from '@/lib/utils'
import {
  DELIVERY_STATUS_STYLES,
  dueLabel,
  getDeliveryBucket,
  isDeliveryStatus,
} from '@/lib/delivery'

export function DeliveryStatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ring-1 whitespace-nowrap',
        isDeliveryStatus(status)
          ? DELIVERY_STATUS_STYLES[status]
          : 'bg-zinc-100 text-zinc-600 ring-zinc-300/50',
        className,
      )}
    >
      {status}
    </span>
  )
}

/** "3 days overdue" / "Due today" / "In 5 days" — coloured by urgency. */
export function DueLabel({
  status,
  expectedDate,
  today,
  className,
}: {
  status: string
  expectedDate: string | null
  today: string
  className?: string
}) {
  const bucket = getDeliveryBucket(
    { delivery_status: status, expected_delivery_date: expectedDate },
    today,
  )
  if (bucket === 'delivered') return null

  const tone =
    bucket === 'overdue'
      ? 'text-red-600'
      : bucket === 'today'
        ? 'text-amber-600'
        : 'text-zinc-500'

  return (
    <span className={cn('text-xs font-medium whitespace-nowrap', tone, className)}>
      {dueLabel(expectedDate, today)}
    </span>
  )
}
