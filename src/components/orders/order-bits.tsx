'use client'

// Small pieces shared by the order screens.

import { cn } from '@/lib/utils'
import { CANCELLED_STAGE, DONE_STAGE, FIRST_STAGE, isClosed, type OrderPaymentStatus } from '@/lib/orders'
import { daysBetween, formatDaySlash, todayIST } from '@/lib/utils/dates'

export const inputCls = cn(
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base text-zinc-900 sm:text-sm',
  'placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20',
  'disabled:bg-zinc-50 disabled:opacity-60',
)
export const labelCls = 'mb-1 block text-sm font-medium text-zinc-700'
export const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50'
export const quietBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50'

export function OrderStageBadge({ stage }: { stage: string }) {
  return (
    <span
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        stage === DONE_STAGE ? 'bg-emerald-100 text-emerald-700'
          : stage === CANCELLED_STAGE ? 'bg-red-100 text-red-700'
            : stage === FIRST_STAGE ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-800',
      )}
    >
      {stage}
    </span>
  )
}

/** A delivery date with "2 days late" / "due today" while the order is open. */
export function DueDate({ date, stage }: { date: string | null; stage: string }) {
  if (!date) return <span className="text-zinc-400">Not set</span>
  const days = daysBetween(todayIST(), date)
  const note = isClosed(stage) || days > 3 ? null : days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} late` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  return (
    <span className="whitespace-nowrap">
      {formatDaySlash(date)}
      {note && <span className={cn('ml-1.5 text-xs font-medium', days < 0 ? 'text-red-600' : 'text-amber-700')}>{note}</span>}
    </span>
  )
}

export function PaymentBadge({ status }: { status: OrderPaymentStatus }) {
  return (
    <span
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        status === 'Paid' ? 'bg-emerald-100 text-emerald-700' : status === 'Partly paid' ? 'bg-amber-100 text-amber-800' : status === 'Unpaid' ? 'bg-red-100 text-red-700' : 'bg-zinc-100 text-zinc-600',
      )}
    >
      {status}
    </span>
  )
}
