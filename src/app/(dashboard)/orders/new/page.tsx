import { redirect } from 'next/navigation'
import { getOrderOptions } from '@/lib/actions/orders'
import { getCurrentAccess } from '@/lib/server/access'
import { PageHeader } from '@/components/shared/page-header'
import { OrderForm } from '@/components/orders/order-form'

export default async function NewOrderPage() {
  const [current, options] = await Promise.all([getCurrentAccess(), getOrderOptions()])
  if (!current?.access.ordersCreate || !options.data) redirect('/orders')
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="New order" breadcrumb={[{ label: 'Orders', href: '/orders' }, { label: 'New order' }]} />
      <OrderForm options={options.data} userId={current.user.id} />
    </div>
  )
}
