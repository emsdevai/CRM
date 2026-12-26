// What a notification on the phone says, and where it may be sent. Kept free of the
// database and the browser so it can be tested.

import type { OrderEvent, OrderReminder } from './orders'

export interface PushMessage {
  title: string
  body: string
  /** The page it opens. */
  url: string
  /** Two messages with the same tag show as one. */
  tag?: string
}

const TITLES: Record<OrderEvent, string> = {
  new_order: 'New order',
  stage: 'Order moved',
  note: 'New note on an order',
  assigned: 'Order given to someone',
  dates: 'Delivery date changed',
  edit: 'Order changed',
  payment: 'Order payment',
}

export const orderMessage = (event: OrderEvent, orderId: string, text: string): PushMessage => ({
  title: TITLES[event],
  body: text,
  url: `/orders/${orderId}`,
})

/** The morning message: one for all dates, never one per order. */
export function reminderMessage(reminders: OrderReminder[], today: string): PushMessage | null {
  if (reminders.length === 0) return null
  const orders = [...new Set(reminders.map((reminder) => reminder.order_id))]
  const shown = reminders.slice(0, 3).map((reminder) => reminder.title)
  const more = reminders.length - shown.length
  return {
    title: orders.length === 1 ? 'Order delivery' : `${orders.length} orders: delivery dates`,
    body: [...shown, ...(more > 0 ? [`and ${more} more`] : [])].join('\n'),
    url: orders.length === 1 ? `/orders/${orders[0]}` : '/orders?show=open',
    tag: `delivery-dates-${today}`,
  }
}

// The services the browsers use. The address comes from the browser, so without this
// list someone could make the server send requests anywhere.
const SERVICES = ['fcm.googleapis.com', 'jmt17.google.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === ''
    && SERVICES.some((service) => url.hostname === service || url.hostname.endsWith(`.${service}`))
}
