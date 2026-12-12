import Link from 'next/link'
import { ArrowRight, Truck } from 'lucide-react'
import { DeliveryStatusBadge, DueLabel } from '@/components/deliveries/delivery-badge'
import { summariseItems, type DeliverySummary } from '@/lib/server/deliveries'
import { formatDayShort } from '@/lib/utils/dates'
import { cn } from '@/lib/utils'

/** Dashboard card: the most urgent open orders, overdue first. */
export function DeliveriesWidget({ summary }: { summary: DeliverySummary }) {
  if (summary.setupRequired) return null

  const { counts, today } = summary
  const rows = summary.open.slice(0, 6)

  const chips: { label: string; value: number; cls: string }[] = [
    { label: 'Overdue', value: counts.overdue, cls: 'bg-red-50 text-red-700 ring-red-200' },
    { label: 'Today', value: counts.today, cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
    { label: 'This week', value: counts.this_week, cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
    { label: 'Upcoming', value: counts.later + counts.unscheduled, cls: 'bg-zinc-50 text-zinc-700 ring-zinc-200' },
  ]

  return (
    <section className="overflow-hidden rounded-3xl border border-zinc-200 bg-white" aria-labelledby="deliveries-widget-title">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-zinc-500" aria-hidden="true" />
          <h3 id="deliveries-widget-title" className="text-sm font-semibold text-zinc-900">
            Deliveries
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <span
              key={chip.label}
              className={cn(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium ring-1',
                chip.cls,
              )}
            >
              <span className="tabular-nums font-semibold">{chip.value}</span> {chip.label}
            </span>
          ))}
          <Link
            href="/deliveries"
            className="flex items-center gap-1 ml-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
          >
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="px-5 pb-6 pt-2 text-sm text-zinc-400">No open deliveries — everything is delivered.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`/invoices/${row.id}`}
                className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-zinc-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900 truncate">
                    {row.customer?.name ?? 'No customer'}
                    <span className="ml-2 font-mono text-xs font-normal text-zinc-500">{row.invoice_no}</span>
                  </p>
                  <p className="text-xs text-zinc-500 truncate">{summariseItems(row.items) || '—'}</p>
                </div>
                <div className="flex flex-none flex-col items-end gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500 tabular-nums">
                      {row.expected_delivery_date ? formatDayShort(row.expected_delivery_date) : 'No date'}
                    </span>
                    <DeliveryStatusBadge status={row.delivery_status} />
                  </div>
                  <DueLabel
                    status={row.delivery_status}
                    expectedDate={row.expected_delivery_date}
                    today={today}
                  />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
