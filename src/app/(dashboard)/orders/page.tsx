import Link from 'next/link'
import { ClipboardList, LayoutGrid, List, Plus } from 'lucide-react'
import { ExportButton } from '@/components/export/export-button'
import { getOrderOptions, getOrders, type OrderListRow } from '@/lib/actions/orders'
import { getCurrentAccess } from '@/lib/server/access'
import { isClosed } from '@/lib/orders'
import { PageHeader } from '@/components/shared/page-header'
import { DueDate, OrderStageBadge, PaymentBadge } from '@/components/orders/order-bits'
import { OrderAlertsCard } from '@/components/orders/order-alerts'
import { cn, formatCurrency } from '@/lib/utils'
import { formatDay12 } from '@/lib/utils/dates'

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

const one = (value: string | string[] | undefined): string => (typeof value === 'string' ? value : '')

export default async function OrdersPage({ searchParams }: PageProps) {
  const params = await searchParams
  const stage = one(params.stage)
  const department = one(params.department)
  const search = one(params.search)
  const board = one(params.view) !== 'list'
  const page = Math.max(1, Number(one(params.page)) || 1)

  const [current, options, orders] = await Promise.all([
    getCurrentAccess(),
    getOrderOptions(),
    getOrders({ stage, department, search, page, board }),
  ])

  const link = (changes: Record<string, string>) => {
    const next = new URLSearchParams()
    for (const [key, value] of Object.entries({ stage, department, search, view: board ? '' : 'list', ...changes })) if (value) next.set(key, value)
    const query = next.toString()
    return query ? `/orders?${query}` : '/orders'
  }

  const error = options.error ?? orders.error
  const openStages = (options.data?.stages ?? []).filter((name) => !isClosed(name))
  const lastPage = Math.max(1, Math.ceil(orders.count / orders.pageSize))

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        description="Custom orders, from the showroom to the factory and back"
       
        actions={!error && <>
          <ExportButton dataset="orders" />
          {current?.access.ordersCreate && <Link href="/orders/new" className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">
            <Plus className="h-4 w-4" /> New order
          </Link>}
        </>}
      />

      {error ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</p>
      ) : (
        <>
          <OrderAlertsCard place="orders" />

          {/* ── Filters: a plain form, so it works before the page's code has loaded ── */}
          <form action="/orders" className="flex flex-wrap items-center gap-3">
            {!board && <input type="hidden" name="view" value="list" />}
            <input type="search" name="search" defaultValue={search} placeholder="Order number, customer…" aria-label="Search orders" className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base sm:w-72 sm:text-sm" />
            <select name="department" defaultValue={department} aria-label="Department" className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base sm:text-sm">
              <option value="">All departments</option>
              {options.data?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            {!board && (
              <select name="stage" defaultValue={stage} aria-label="Stage" className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base sm:text-sm">
                <option value="">All stages</option>
                {options.data?.stages.map((name) => <option key={name} value={name}>{name} ({orders.stageCounts[name] ?? 0})</option>)}
              </select>
            )}
            <button type="submit" className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Show</button>
            <div className="ml-auto flex rounded-lg border border-zinc-200 bg-white p-1 text-sm">
              <Link href={link({ view: '', stage: '', page: '' })} className={cn('flex items-center gap-1.5 rounded px-2.5 py-1', board ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-500')}><LayoutGrid className="h-4 w-4" /> Stages</Link>
              <Link href={link({ view: 'list', page: '' })} className={cn('flex items-center gap-1.5 rounded px-2.5 py-1', !board ? 'bg-zinc-100 font-medium text-zinc-900' : 'text-zinc-500')}><List className="h-4 w-4" /> List</Link>
            </div>
          </form>

          {board ? (
            <div className="flex flex-col gap-4 md:flex-row md:overflow-x-auto md:pb-3">
              {openStages.map((name) => {
                const cards = orders.data.filter((order) => order.stage === name)
                return (
                  <section key={name} className="flex-none rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 md:w-72">
                    <h2 className="mb-2 flex items-center justify-between text-sm font-semibold text-zinc-800">
                      {name}
                      <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-zinc-600 ring-1 ring-zinc-200">{orders.stageCounts[name] ?? 0}</span>
                    </h2>
                    <div className="space-y-2">
                      {cards.length === 0 && <p className="py-3 text-center text-xs text-zinc-400">No orders</p>}
                      {cards.map((order) => <OrderCard key={order.id} order={order} />)}
                    </div>
                  </section>
                )
              })}
            </div>
          ) : (
            <OrderTable orders={orders.data} />
          )}

          {!board && lastPage > 1 && (
            <div className="flex items-center justify-between text-sm text-zinc-600">
              <span>{orders.count.toLocaleString('en-IN')} orders</span>
              <span className="flex items-center gap-3">
                {page > 1 && <Link href={link({ page: String(page - 1) })} className="rounded-lg border border-zinc-200 bg-white px-3 py-2 font-medium hover:bg-zinc-50">Previous</Link>}
                Page {page} of {lastPage}
                {page < lastPage && <Link href={link({ page: String(page + 1) })} className="rounded-lg border border-zinc-200 bg-white px-3 py-2 font-medium hover:bg-zinc-50">Next</Link>}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function OrderCard({ order }: { order: OrderListRow }) {
  return (
    <Link href={`/orders/${order.id}`} className="block rounded-lg border border-zinc-200 bg-white p-3 text-sm transition-shadow hover:shadow-md">
      <span className="flex items-center justify-between gap-2">
        <span className="font-semibold text-zinc-900">#{order.order_no}</span>
        {order.money && <PaymentBadge status={order.money.status} />}
      </span>
      <span className="mt-1 block font-medium text-zinc-800">{order.customer_name}</span>
      <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-500">{order.items}</span>
      <span className="mt-2 block space-y-0.5 text-xs text-zinc-600">
        <span className="flex justify-between gap-2"><span className="text-zinc-400">Factory</span><DueDate date={order.factory_delivery_date} stage={order.stage} /></span>
        <span className="flex justify-between gap-2"><span className="text-zinc-400">Customer</span><DueDate date={order.customer_delivery_date} stage={order.stage} /></span>
      </span>
      {(order.department || order.assigned_to) && (
        <span className="mt-2 block border-t border-zinc-100 pt-2 text-xs text-zinc-500">{[order.department, order.assigned_to].filter(Boolean).join(' · ')}</span>
      )}
    </Link>
  )
}

function OrderTable({ orders }: { orders: OrderListRow[] }) {
  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-xl border border-zinc-200 bg-white py-16 text-center">
        <ClipboardList className="mb-3 h-8 w-8 text-zinc-300" />
        <p className="text-sm font-medium text-zinc-900">No orders found</p>
      </div>
    )
  }
  const head = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500'
  const withMoney = orders.some((order) => order.money)
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <div className="overflow-x-auto">
        <table className="phone-cards w-full text-sm">
          <thead className="bg-zinc-50">
            <tr>
              <th className={head}>Order</th><th className={head}>Customer</th><th className={head}>Items</th><th className={head}>Stage</th>
              <th className={head}>Department</th><th className={head}>Factory date</th><th className={head}>Customer date</th>
              {withMoney && <th className={head}>Balance</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {orders.map((order) => (
              <tr key={order.id} className="hover:bg-zinc-50">
                <td className="px-4 py-3">
                  <Link href={`/orders/${order.id}`} className="font-semibold text-blue-700 hover:underline">#{order.order_no}</Link>
                  <span className="block text-xs text-zinc-500">{formatDay12(order.order_date)}</span>
                </td>
                <td className="px-4 py-3">{order.customer_name}{order.customer_phone && <span className="block text-xs text-zinc-500">{order.customer_phone}</span>}</td>
                <td className="px-4 py-3"><span className="line-clamp-2 max-w-xs">{order.items}</span></td>
                <td className="px-4 py-3"><OrderStageBadge stage={order.stage} /></td>
                <td className="px-4 py-3">{order.department ?? '—'}</td>
                <td className="px-4 py-3"><DueDate date={order.factory_delivery_date} stage={order.stage} /></td>
                <td className="px-4 py-3"><DueDate date={order.customer_delivery_date} stage={order.stage} /></td>
                {withMoney && <td className="px-4 py-3">{order.money && <><span className="tabular-nums">{formatCurrency(order.money.due)}</span> <PaymentBadge status={order.money.status} /></>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
