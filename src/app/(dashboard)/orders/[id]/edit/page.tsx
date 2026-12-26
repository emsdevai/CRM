import { notFound, redirect } from 'next/navigation'
import { getOrder, getOrderOptions } from '@/lib/actions/orders'
import { getCurrentAccess } from '@/lib/server/access'
import { PageHeader } from '@/components/shared/page-header'
import { OrderForm } from '@/components/orders/order-form'

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [current, options, { data: order }] = await Promise.all([getCurrentAccess(), getOrderOptions(), getOrder(id)])
  if (!order || !options.data || !current) notFound()
  if (!order.can.edit) redirect(`/orders/${id}`)
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={`Edit order ${order.order_no}`}
        breadcrumb={[{ label: 'Orders', href: '/orders' }, { label: `#${order.order_no}`, href: `/orders/${id}` }, { label: 'Edit' }]}
      />
      <OrderForm options={options.data} order={order} userId={current.user.id} />
    </div>
  )
}
