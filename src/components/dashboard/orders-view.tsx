// The dashboard's Orders view: what is open, late and due, where the work is, and
// (admins only) the money. Every figure opens the orders behind it.

import Link from 'next/link'
import { AlarmClock, ArrowRight, CalendarClock, ClipboardList, Hammer, Plus } from 'lucide-react'
import { getOrderStats } from '@/lib/actions/orders'
import { ExportButton } from '@/components/export/export-button'
import { OrderAlertsCard } from '@/components/orders/order-alerts'
import { DueDate, OrderStageBadge } from '@/components/orders/order-bits'
import { CountUp } from '@/components/dashboard/count-up'
import { getGreeting, longToday } from '@/components/dashboard/greeting'
import { KpiTile } from '@/components/dashboard/kpi-tile'
import { Spotlight } from '@/components/dashboard/spotlight'
import { cn } from '@/lib/utils'

const card = 'reveal flex h-full flex-col rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6'
const title = 'text-base font-semibold tracking-tight text-zinc-900'
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
const monthLabel = (month: string, style: 'short' | 'long') =>
  new Intl.DateTimeFormat('en-IN', { month: style, ...(style === 'long' ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`))

export async function OrdersView({ name, canCreate }: { name: string | null; canCreate: boolean }) {
  const { data: stats, error } = await getOrderStats()
  if (!stats) return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</p>

  const lead = 'font-semibold underline underline-offset-4'
  const thisMonth = stats.months[stats.months.length - 1]
  const lastMonth = stats.months[stats.months.length - 2]

  return (
    <div className="space-y-4 sm:space-y-5">
      <Spotlight color="rgb(240 217 140 / 0.16)" size="30rem" className="walnut settle-in overflow-hidden rounded-3xl px-5 py-6 shadow-[var(--shadow-float)] sm:px-8 sm:py-8">
        <div className="aurora-a" aria-hidden="true" />
        <div className="aurora-b" aria-hidden="true" />
        <div className="relative z-10">
          <p className="text-sm font-medium text-orange-50/60">{longToday()}</p>
          <h1 className="mt-1.5 text-3xl font-semibold leading-[1.05] tracking-tight text-white sm:text-[2.75rem]">{getGreeting(name)}</h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-orange-50/75 sm:text-lg">
            <Link href="/orders?show=open" className={cn(lead, 'text-gold-200 decoration-gold-300/40 hover:decoration-gold-200')}>{plural(stats.open, 'order is open', 'orders are open')}</Link>
            {', '}
            <Link href="/orders?show=late" className={cn(lead, stats.late > 0 ? 'text-red-300 decoration-red-300/50 hover:decoration-red-300' : 'text-gold-200 decoration-gold-300/40 hover:decoration-gold-200')}>{stats.late > 0 ? `${stats.late.toLocaleString('en-IN')} late` : 'none late'}</Link>
            {' and '}
            <Link href="/orders?show=week" className={cn(lead, 'text-gold-200 decoration-gold-300/40 hover:decoration-gold-200')}>{stats.dueWeek > 0 ? `${stats.dueWeek.toLocaleString('en-IN')} due in the next 7 days` : 'none due in the next 7 days'}</Link>.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            {canCreate && (
              <Link href="/orders/new" className="btn-brass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2c160b]">
                <Plus className="h-4 w-4" aria-hidden="true" /> New order
              </Link>
            )}
            <Link href="/orders" className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200">
              <ClipboardList className="h-4 w-4" aria-hidden="true" /> All orders
            </Link>
            <ExportButton dataset="orders" label="Export orders" className="rounded-full border-white/20 bg-white/[0.08] px-4 py-2.5 font-semibold text-white hover:bg-white/[0.16]" />
          </div>
        </div>
      </Spotlight>

      <OrderAlertsCard place="dashboard" />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiTile title="Open orders" value={stats.open} format="number" note="not delivered yet" icon={Hammer} href="/orders?show=open" delay={0.12} />
        <KpiTile title="Late orders" value={stats.late} format="number" note="a delivery date has passed" icon={AlarmClock} href="/orders?show=late" delay={0.18} />
        <KpiTile title="Due in 7 days" value={stats.dueWeek} format="number" note="factory or customer date" icon={CalendarClock} href="/orders?show=week" delay={0.24} />
        <KpiTile title="New this month" value={thisMonth.count} format="number" note={`${lastMonth.count.toLocaleString('en-IN')} last month · ${plural(stats.deliveredThisMonth, 'delivered', 'delivered')} this month`} icon={ClipboardList} href="/orders" delay={0.3} />
      </div>

      {stats.money && (
        <section className={card} aria-labelledby="orders-money">
          <h2 id="orders-money" className={title}>Money on orders <span className="font-normal text-zinc-500">(only admins see this)</span></h2>
          <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {([
              ['Orders taken this month', stats.money.takenThisMonth, 'Value of the new orders'],
              ['Received this month', stats.money.receivedThisMonth, 'Advances and payments'],
              ['Balance to collect', stats.money.due, `On ${plural(stats.money.dueCount, 'order', 'orders')}, delivered ones too`],
            ] as const).map(([label, value, note]) => (
              <div key={label} className="rounded-2xl bg-zinc-50 p-4">
                <dt className="text-[13px] font-medium text-zinc-500">{label}</dt>
                <dd className="mt-2 font-display text-2xl font-semibold leading-none tracking-tight text-zinc-900"><CountUp value={value} format="currency" /></dd>
                <dd className="mt-2 text-xs text-zinc-500">{note}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
        <Bars
          id="orders-by-stage"
          heading="Where the open orders are"
          empty="No open orders"
          rows={stats.stages.map((row) => ({ name: row.stage, count: row.count, href: `/orders?stage=${encodeURIComponent(row.stage)}` }))}
        />
        <Bars
          id="orders-by-department"
          heading="Open orders by department"
          empty="No open orders"
          rows={stats.departments.map((row) => ({ name: row.name, count: row.count, late: row.late, href: row.id ? `/orders?show=open&department=${row.id}` : '/orders?show=open' }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        <Months months={stats.months} />
        <section className={cn(card, 'lg:col-span-2')} aria-labelledby="orders-next">
          <div className="flex items-center justify-between gap-3">
            <h2 id="orders-next" className={title}>Next to deliver</h2>
            <Link href="/orders?show=open" className="group flex items-center gap-1 text-sm font-medium text-blue-700 hover:text-blue-800">
              Open orders <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </div>
          {stats.next.length === 0 ? (
            <p className="flex flex-1 items-center justify-center py-10 text-sm text-zinc-400">No open order has a delivery date</p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-100">
              {stats.next.map((order) => (
                <li key={order.id}>
                  <Link href={`/orders/${order.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl px-2 py-3 text-sm transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700">
                    <span className="min-w-0">
                      <span className="font-semibold text-zinc-900">#{order.order_no}</span> <span className="text-zinc-700">{order.customer_name}</span>
                      <span className="mt-1 block"><OrderStageBadge stage={order.stage} /></span>
                    </span>
                    <span className="text-zinc-700">
                      <span className="mr-2 text-xs text-zinc-500">{order.kind === 'customer' ? 'Customer' : 'Factory'}</span>
                      <DueDate date={order.due} stage={order.stage} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

/** One bar per row, all in one colour: the length is the number. */
function Bars({ id, heading, empty, rows }: { id: string; heading: string; empty: string; rows: { name: string; count: number; late?: number; href: string }[] }) {
  const max = Math.max(...rows.map((row) => row.count), 1)
  return (
    <section className={card} aria-labelledby={id}>
      <h2 id={id} className={title}>{heading}</h2>
      {rows.every((row) => row.count === 0) ? (
        <p className="flex flex-1 items-center justify-center py-10 text-sm text-zinc-400">{empty}</p>
      ) : (
        <ul className="mt-4 space-y-1">
          {rows.map((row, index) => (
            <li key={row.name}>
              <Link
                href={row.href}
                title={`${row.name}: ${plural(row.count, 'order', 'orders')}${row.late ? `, ${row.late} late` : ''}`}
                className="block rounded-xl px-2 py-2 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
              >
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-medium text-zinc-700">{row.name}</span>
                  <span className="flex flex-none items-baseline gap-2">
                    {!!row.late && <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600"><AlarmClock className="h-3 w-3 self-center" aria-hidden="true" />{row.late} late</span>}
                    <span className="font-display font-semibold tabular-nums text-zinc-900">{row.count}</span>
                  </span>
                </span>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-r bg-zinc-100">
                  <span className="grow-x block h-full rounded-r bg-blue-600" style={{ width: row.count > 0 ? `${Math.max(2, (row.count / max) * 100)}%` : 0, '--d': `${0.1 + index * 0.06}s` } as React.CSSProperties} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** New orders in each of the last six months. */
function Months({ months }: { months: { month: string; count: number }[] }) {
  const max = Math.max(...months.map((m) => m.count), 1)
  return (
    <section className={card} aria-labelledby="orders-months">
      <h2 id="orders-months" className={title}>New orders each month</h2>
      <ul className="mt-5 flex min-h-48 flex-1 items-stretch gap-2 border-b border-zinc-200">
        {months.map((m) => (
          <li key={m.month} title={`${monthLabel(m.month, 'long')}: ${plural(m.count, 'order', 'orders')}`} className="group flex flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-xs font-medium tabular-nums text-zinc-700"><span className="sr-only">{monthLabel(m.month, 'long')}: </span>{m.count}</span>
            <span className="w-full max-w-8 rounded-t bg-blue-600 transition-[filter] group-hover:brightness-110" style={{ height: m.count > 0 ? `${Math.max(3, (m.count / max) * 82)}%` : 0 }} />
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex gap-2" aria-hidden="true">
        {months.map((m) => <span key={m.month} className="flex-1 text-center text-xs text-zinc-500">{monthLabel(m.month, 'short')}</span>)}
      </div>
    </section>
  )
}
