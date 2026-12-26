import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Phone, Truck } from 'lucide-react'
import { ExportButton } from '@/components/export/export-button'
import { PageHeader } from '@/components/shared/page-header'
import { PaymentBadge } from '@/components/shared/status-badge'
import { DeliveryEditor } from '@/components/deliveries/delivery-editor'
import { DeliveryStatusBadge, DueLabel } from '@/components/deliveries/delivery-badge'
import { getSessionContext } from '@/lib/server/context'
import {
  fetchDeliveries,
  fetchDeliverySummary,
  summariseItems,
  type DeliveryRow,
} from '@/lib/server/deliveries'
import { DELIVERY_BUCKET_LABELS, getDeliveryBucket, type DeliveryBucket } from '@/lib/delivery'
import { formatDay12, toISTDate } from '@/lib/utils/dates'
import { cn, formatCurrency } from '@/lib/utils'

export const metadata = { title: 'Deliveries — Jangid Brothers CRM' }

interface PageProps {
  searchParams: Promise<{ view?: string }>
}

const OPEN_BUCKETS: Exclude<DeliveryBucket, 'delivered'>[] = [
  'overdue',
  'today',
  'this_week',
  'later',
  'unscheduled',
]

const BUCKET_TONE: Record<Exclude<DeliveryBucket, 'delivered'>, string> = {
  overdue: 'text-red-700',
  today: 'text-amber-700',
  this_week: 'text-zinc-900',
  later: 'text-zinc-900',
  unscheduled: 'text-zinc-500',
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
  href,
}: {
  label: string
  value: number
  icon: typeof Truck
  tone: 'red' | 'amber' | 'blue' | 'zinc' | 'emerald'
  href: string
}) {
  const tones = {
    red: 'border-red-200 bg-red-50/60 text-red-700',
    amber: 'border-amber-200 bg-amber-50/60 text-amber-700',
    blue: 'border-blue-200 bg-blue-50/60 text-blue-700',
    zinc: 'border-zinc-200 bg-white text-zinc-900',
    emerald: 'border-emerald-200 bg-emerald-50/60 text-emerald-700',
  }
  return (
    <Link
      href={href}
      className={cn(
        'rounded-xl border p-4 transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
        tones[tone],
      )}
    >
      <div className="flex items-center gap-2 mb-1.5">
        <Icon className="w-4 h-4" aria-hidden="true" />
        <p className="text-xs font-medium text-zinc-600">{label}</p>
      </div>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
    </Link>
  )
}

function DeliveryCard({ row, today }: { row: DeliveryRow; today: string }) {
  const delivered = row.delivery_status === 'Delivered'
  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Link
              href={`/invoices/${row.id}`}
              className="text-sm font-mono font-semibold text-zinc-900 hover:text-blue-600"
            >
              {row.invoice_no}
            </Link>
            {row.customer ? (
              <Link
                href={`/customers/${row.customer.id}`}
                className="text-sm font-medium text-zinc-800 hover:text-blue-600 truncate"
              >
                {row.customer.name}
              </Link>
            ) : (
              <span className="text-sm text-zinc-400">No customer</span>
            )}
            {row.customer?.city && (
              <span className="text-xs text-zinc-500">{row.customer.city}</span>
            )}
            {row.customer?.phone && (
              <a
                href={`tel:${row.customer.phone}`}
                className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-blue-600"
              >
                <Phone className="w-3 h-3" aria-hidden="true" />
                {row.customer.phone}
              </a>
            )}
          </div>

          {row.items.length > 0 && (
            <p className="text-sm text-zinc-600 truncate">{summariseItems(row.items, 3)}</p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span>Ordered {formatDay12(toISTDate(row.invoice_date))}</span>
            {delivered ? (
              row.delivered_at && (
                <span className="text-emerald-700 font-medium">
                  Delivered {formatDay12(toISTDate(row.delivered_at))}
                </span>
              )
            ) : (
              <>
                <span>
                  Due{' '}
                  {row.expected_delivery_date ? formatDay12(row.expected_delivery_date) : '—'}
                </span>
                <DueLabel
                  status={row.delivery_status}
                  expectedDate={row.expected_delivery_date}
                  today={today}
                />
              </>
            )}
            <span className="tabular-nums">{formatCurrency(row.grand_total ?? 0)}</span>
            <PaymentBadge status={row.payment_status} />
            {row.salesperson?.name && <span>{row.salesperson.name}</span>}
          </div>

          {row.delivery_notes && (
            <p className="text-xs text-zinc-500 italic">Note: {row.delivery_notes}</p>
          )}
        </div>

        <div className="flex-none">
          {delivered ? (
            <DeliveryStatusBadge status={row.delivery_status} />
          ) : (
            <DeliveryEditor
              invoiceId={row.id}
              status={row.delivery_status}
              expectedDate={row.expected_delivery_date}
            />
          )}
        </div>
      </div>
    </li>
  )
}

export default async function DeliveriesPage({ searchParams }: PageProps) {
  const { view = 'open' } = await searchParams
  const showDelivered = view === 'delivered'

  const ctx = await getSessionContext()
  if (!ctx) redirect('/login')

  const [summary, deliveredResult] = await Promise.all([
    fetchDeliverySummary(ctx),
    showDelivered
      ? fetchDeliveries(ctx, { scope: 'delivered', limit: 100 })
      : Promise.resolve(null),
  ])

  const { today, counts } = summary

  const grouped = new Map<Exclude<DeliveryBucket, 'delivered'>, DeliveryRow[]>()
  for (const row of summary.open) {
    const bucket = getDeliveryBucket(row, today)
    if (bucket === 'delivered') continue
    grouped.set(bucket, [...(grouped.get(bucket) ?? []), row])
  }

  const openTotal = summary.open.length

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deliveries"
        description="Every confirmed order, when it is due, and what is running late"
        actions={<ExportButton dataset="deliveries" />}
      />

      {summary.setupRequired && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
        >
          <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 flex-none" aria-hidden="true" />
          <p className="text-sm text-amber-800">
            Delivery tracking needs a one-time database update. Ask an admin to run{' '}
            <code className="font-mono text-xs">0015_delivery_tracking_quote_numbers_ai_usage.sql</code>{' '}
            in the Supabase SQL editor.
          </p>
        </div>
      )}

      {summary.error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Could not load deliveries: {summary.error}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <SummaryCard label="Overdue" value={counts.overdue} icon={AlertTriangle} tone="red" href="/deliveries#overdue" />
        <SummaryCard label="Due today" value={counts.today} icon={Clock} tone="amber" href="/deliveries#today" />
        <SummaryCard label="Later this week" value={counts.this_week} icon={CalendarClock} tone="blue" href="/deliveries#this_week" />
        <SummaryCard label="Upcoming" value={counts.later + counts.unscheduled} icon={Truck} tone="zinc" href="/deliveries#later" />
        <SummaryCard label="Delivered this month" value={counts.deliveredThisMonth} icon={CheckCircle2} tone="emerald" href="/deliveries?view=delivered" />
      </div>

      <div className="flex items-center gap-1">
        {[
          { label: `Open orders (${openTotal})`, value: 'open', href: '/deliveries' },
          { label: 'Delivered', value: 'delivered', href: '/deliveries?view=delivered' },
        ].map((tab) => (
          <Link
            key={tab.value}
            href={tab.href}
            aria-current={(showDelivered ? 'delivered' : 'open') === tab.value ? 'page' : undefined}
            className={cn(
              'px-3 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap transition-colors',
              (showDelivered ? 'delivered' : 'open') === tab.value
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-600 hover:bg-zinc-100',
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {showDelivered ? (
        <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
          {deliveredResult && deliveredResult.data.length > 0 ? (
            <ul className="divide-y divide-zinc-100">
              {deliveredResult.data.map((row) => (
                <DeliveryCard key={row.id} row={row} today={today} />
              ))}
            </ul>
          ) : (
            <p className="px-5 py-14 text-center text-sm text-zinc-500">
              Nothing has been marked as delivered yet.
            </p>
          )}
        </section>
      ) : openTotal === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center rounded-xl border border-zinc-200 bg-white">
          <div className="w-14 h-14 rounded-2xl bg-zinc-100 flex items-center justify-center mb-4">
            <Truck className="w-7 h-7 text-zinc-400" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-zinc-900 mb-1">No open deliveries</h3>
          <p className="text-sm text-zinc-500">
            Orders appear here as soon as a quotation is converted to an invoice.
          </p>
        </div>
      ) : (
        OPEN_BUCKETS.map((bucket) => {
          const rows = grouped.get(bucket)
          if (!rows?.length) return null
          return (
            <section
              key={bucket}
              id={bucket}
              className="rounded-xl border border-zinc-200 bg-white overflow-hidden scroll-mt-4"
            >
              <h2
                className={cn(
                  'px-4 sm:px-5 py-3 text-sm font-semibold border-b border-zinc-100 bg-zinc-50/60',
                  BUCKET_TONE[bucket],
                )}
              >
                {DELIVERY_BUCKET_LABELS[bucket]}{' '}
                <span className="font-normal text-zinc-500">({rows.length})</span>
              </h2>
              <ul className="divide-y divide-zinc-100">
                {rows.map((row) => (
                  <DeliveryCard key={row.id} row={row} today={today} />
                ))}
              </ul>
            </section>
          )
        })
      )}
    </div>
  )
}
