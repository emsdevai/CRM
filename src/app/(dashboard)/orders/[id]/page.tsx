import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, Camera, ClipboardList, IndianRupee, MessageSquare, Pencil, UserPlus, type LucideIcon } from 'lucide-react'
import { getOrder, getOrderOptions } from '@/lib/actions/orders'
import { canOpen } from '@/lib/access'
import { getCurrentAccess } from '@/lib/server/access'
import { PageHeader } from '@/components/shared/page-header'
import { DueDate, OrderStageBadge } from '@/components/orders/order-bits'
import { OrderAssign, OrderDelete, OrderMoney, OrderNoteBox, OrderStageStepper } from '@/components/orders/order-actions'
import { formatCurrency, formatDateTime } from '@/lib/utils'
import { formatDaySlash } from '@/lib/utils/dates'

const ACTIVITY_ICONS: Record<string, LucideIcon> = {
  created: ClipboardList, note: MessageSquare, stage: ArrowRight, edit: Pencil, assigned: UserPlus, photo: Camera, payment: IndianRupee,
}

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ data: order, error }, options, current] = await Promise.all([getOrder(id), getOrderOptions(), getCurrentAccess()])
  if (!order) {
    if (error?.includes('not found')) notFound()
    return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</p>
  }
  const people = options.data?.people ?? []
  const nameOf = (personId: string | null) => people.find((person) => person.id === personId)?.name ?? '—'
  const card = 'rounded-xl border border-zinc-200 bg-white p-4 sm:p-5'
  const customerLink = order.customer && current && canOpen(current.access, 'customers') ? `/customers/${order.customer.id}` : null

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Order ${order.order_no}`}
        description={order.customer_name}
       
        breadcrumb={[{ label: 'Orders', href: '/orders' }, { label: `#${order.order_no}` }]}
        actions={
          <>
            <OrderStageBadge stage={order.stage} />
            {order.can.edit && (
              <Link href={`/orders/${order.id}/edit`} className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                <Pencil className="h-4 w-4" /> Edit
              </Link>
            )}
            {order.can.delete && <OrderDelete orderId={order.id} orderNo={order.order_no} />}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <section className={card}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
              <Fact label="Order date">{formatDaySlash(order.order_date)}</Fact>
              <Fact label="Customer delivery"><DueDate date={order.customer_delivery_date} stage={order.stage} /></Fact>
              <Fact label="Factory delivery"><DueDate date={order.factory_delivery_date} stage={order.stage} /></Fact>
              <Fact label="Department">{order.department ?? '—'}</Fact>
              <Fact label="Order taken by">{nameOf(order.taken_by)}</Fact>
              <Fact label="Given to">{nameOf(order.assigned_to)}</Fact>
            </dl>
          </section>

          <section className={card}>
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">What to make</h2>
            <ol className="divide-y divide-zinc-100">
              {order.items.map((item, index) => (
                <li key={item.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="w-5 flex-none text-sm text-zinc-400">{index + 1}.</span>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium text-zinc-900">{item.name}</p>
                    {item.size && <p className="text-zinc-600">Size: {item.size}</p>}
                    {item.description && <p className="whitespace-pre-line text-zinc-600">{item.description}</p>}
                  </div>
                  <div className="flex-none text-right text-sm">
                    <p className="font-medium text-zinc-900">Qty {item.qty}</p>
                    {item.rate !== null && <p className="tabular-nums text-zinc-500">{formatCurrency(item.rate * item.qty)}</p>}
                  </div>
                </li>
              ))}
            </ol>
            {order.instructions && (
              <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
                <p className="mb-0.5 text-xs font-semibold">Instructions for the factory</p>
                <p className="whitespace-pre-line">{order.instructions}</p>
              </div>
            )}
          </section>

          {order.photos.length > 0 && (
            <section className={card}>
              <h2 className="mb-3 text-sm font-semibold text-zinc-900">Sketch and photos</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {order.photos.map((photo, index) => (
                  <a key={photo.path} href={photo.url} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a private photo behind a link that expires */}
                    <img src={photo.url} alt={`Order photo ${index + 1}`} className="aspect-square w-full rounded-lg border border-zinc-200 bg-zinc-50 object-contain" />
                  </a>
                ))}
              </div>
            </section>
          )}

          <section className={card}>
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">Notes and activity</h2>
            <OrderNoteBox orderId={order.id} />
            <ul className="mt-4 space-y-3">
              {order.activities.map((activity) => {
                const Icon = ACTIVITY_ICONS[activity.type] ?? ClipboardList
                return (
                  <li key={activity.id} className="flex gap-3">
                    <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-zinc-100 text-zinc-500"><Icon className="h-3.5 w-3.5" /></span>
                    <div className="min-w-0 flex-1">
                      <p className={activity.type === 'note' ? 'whitespace-pre-line break-words rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-900' : 'text-sm text-zinc-700'}>{activity.text}</p>
                      <p className="mt-0.5 text-xs text-zinc-500">{[activity.by, formatDateTime(activity.created_at)].filter(Boolean).join(' · ')}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>

        <div className="space-y-5">
          <OrderStageStepper orderId={order.id} stage={order.stage} stages={options.data?.stages ?? [order.stage]} canCancel={order.can.edit} />
          {order.money && <OrderMoney orderId={order.id} money={order.money} />}
          {order.customer && (
            <section className={card}>
              <h2 className="mb-2 text-sm font-semibold text-zinc-900">Customer</h2>
              <div className="space-y-1 text-sm text-zinc-700">
                {customerLink
                  ? <Link href={customerLink} className="font-medium text-blue-700 hover:underline">{order.customer_name}</Link>
                  : <p className="font-medium">{order.customer_name}</p>}
                {order.customer.number && <p className="text-xs text-zinc-500">{order.customer.number}</p>}
                {order.customer.phone && <p><a href={`tel:${order.customer.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{order.customer.phone}</a></p>}
                <p className="text-zinc-600">{[order.customer.address, order.customer.city, order.customer.state].filter(Boolean).join(', ')}</p>
              </div>
            </section>
          )}
          {order.can.assign && <OrderAssign key={order.assigned_to ?? 'none'} orderId={order.id} assignedTo={order.assigned_to} people={people} />}
        </div>
      </div>
    </div>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-zinc-900">{children}</dd>
    </div>
  )
}
