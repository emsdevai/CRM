// The rules of order management, kept free of the database so they can be tested:
// stages, who may do what, the money sums, and which orders need a reminder.

import type { Access } from './access'
import { addDays, daysBetween, formatDaySlash, isDay } from './utils/dates'

// ---------------------------------------------------------------------------
// Settings (business_settings, key "orders")
// ---------------------------------------------------------------------------

/** Every order starts at the first and ends at one of the last two; the admin names the steps between. */
export const FIRST_STAGE = 'Order Placed'
export const DONE_STAGE = 'Delivered'
export const CANCELLED_STAGE = 'Cancelled'
export const DEFAULT_MIDDLE_STAGES = ['Accepted by Factory', 'In Production', 'Finishing', 'Quality Check', 'Ready for Delivery']

export type OrderEvent = 'new_order' | 'stage' | 'note' | 'assigned' | 'dates' | 'edit' | 'payment'

export const ORDER_EVENTS: { key: OrderEvent; label: string }[] = [
  { key: 'new_order', label: 'A new order is placed' },
  { key: 'stage', label: 'An order moves to another stage' },
  { key: 'note', label: 'Someone writes a note' },
  { key: 'assigned', label: 'An order is given to someone' },
  { key: 'dates', label: 'A delivery date is changed' },
  { key: 'edit', label: 'Anything else on an order is changed' },
  { key: 'payment', label: 'A payment is added or removed (only admins are told)' },
]

/** The events there were before "known" was saved with the settings. */
const FIRST_EVENTS: OrderEvent[] = ['new_order', 'stage', 'note', 'assigned', 'dates']

export interface OrderSettings {
  middleStages: string[]
  /** The first order made in the app gets this number, so it can carry on from the paper book. */
  startNumber: number
  alerts: {
    /** Remind this many days before the date; 0 = only on the day and when late. */
    factoryDays: number
    customerDays: number
    /** Where the reminder window opens by itself. */
    popupOnLogin: boolean
    showOnDashboard: boolean
    popupOnOrders: boolean
    events: OrderEvent[]
    /** The events the admin could choose from when this was saved; a newer one starts switched on. */
    knownEvents: OrderEvent[]
    /** Who is told. The person who does something is never told about it. */
    notifyAdmins: boolean
    notifyTakenBy: boolean
    notifyAssigned: boolean
    /** app_roles ids: everyone with these roles is told about every order. */
    notifyRoles: string[]
  }
}

export const DEFAULT_ORDER_SETTINGS: OrderSettings = {
  middleStages: DEFAULT_MIDDLE_STAGES,
  startNumber: 1,
  alerts: {
    factoryDays: 3,
    customerDays: 3,
    popupOnLogin: true,
    showOnDashboard: true,
    popupOnOrders: true,
    events: ORDER_EVENTS.map((event) => event.key),
    knownEvents: ORDER_EVENTS.map((event) => event.key),
    notifyAdmins: true,
    notifyTakenBy: true,
    notifyAssigned: true,
    notifyRoles: [],
  },
}

const text = (value: unknown, max = 60): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const whole = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'string' && value.trim() === '' ? NaN : Number(value)
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}

export function cleanStages(value: unknown): string[] {
  const fixed = [FIRST_STAGE, DONE_STAGE, CANCELLED_STAGE].map((stage) => stage.toLowerCase())
  const stages: string[] = []
  for (const entry of Array.isArray(value) ? value : []) {
    const name = text(entry, 40)
    const key = name.toLowerCase()
    if (name && !fixed.includes(key) && !stages.some((stage) => stage.toLowerCase() === key)) stages.push(name)
  }
  return stages
}

/** What is stored, made safe to use; anything missing takes its default. */
export function readOrderSettings(stored: unknown): OrderSettings {
  const value = (stored && typeof stored === 'object' ? stored : {}) as Record<string, any>
  const alerts = (value.alerts && typeof value.alerts === 'object' ? value.alerts : {}) as Record<string, any>
  const base = DEFAULT_ORDER_SETTINGS
  const known: unknown[] = Array.isArray(alerts.knownEvents) ? alerts.knownEvents : FIRST_EVENTS
  const flag = (given: unknown, fallback: boolean) => (typeof given === 'boolean' ? given : fallback)
  return {
    middleStages: Array.isArray(value.middleStages) ? cleanStages(value.middleStages) : base.middleStages,
    startNumber: whole(value.startNumber, 1, 9_999_999, base.startNumber),
    alerts: {
      factoryDays: whole(alerts.factoryDays, 0, 60, base.alerts.factoryDays),
      customerDays: whole(alerts.customerDays, 0, 60, base.alerts.customerDays),
      popupOnLogin: flag(alerts.popupOnLogin, base.alerts.popupOnLogin),
      showOnDashboard: flag(alerts.showOnDashboard, base.alerts.showOnDashboard),
      popupOnOrders: flag(alerts.popupOnOrders, base.alerts.popupOnOrders),
      events: Array.isArray(alerts.events)
        ? ORDER_EVENTS.map((event) => event.key).filter((key) => alerts.events.includes(key) || !known.includes(key))
        : base.alerts.events,
      knownEvents: base.alerts.knownEvents,
      notifyAdmins: flag(alerts.notifyAdmins, base.alerts.notifyAdmins),
      notifyTakenBy: flag(alerts.notifyTakenBy, base.alerts.notifyTakenBy),
      notifyAssigned: flag(alerts.notifyAssigned, base.alerts.notifyAssigned),
      notifyRoles: Array.isArray(alerts.notifyRoles) ? alerts.notifyRoles.filter((id: unknown) => typeof id === 'string') : [],
    },
  }
}

export function allStages(settings: Pick<OrderSettings, 'middleStages'>): string[] {
  return [FIRST_STAGE, ...settings.middleStages, DONE_STAGE, CANCELLED_STAGE]
}

export const isClosed = (stage: string): boolean => stage === DONE_STAGE || stage === CANCELLED_STAGE

// ---------------------------------------------------------------------------
// Who may do what
// ---------------------------------------------------------------------------

export interface OrderPeople {
  taken_by: string | null
  assigned_to: string | null
  created_by: string | null
}

export interface OrderViewer {
  id: string
  access: Pick<Access, 'role' | 'ordersScope' | 'ordersCreate' | 'ordersCustomer'>
  /** The people who report to this person (managers). */
  teamIds?: string[]
}

const people = (order: OrderPeople) => [order.taken_by, order.assigned_to, order.created_by]

/** Everyone who sees an order may also write notes on it and move its stage. */
export function canSeeOrder(viewer: OrderViewer, order: OrderPeople): boolean {
  if (viewer.access.role === 'admin' || viewer.access.ordersScope === 'all') return true
  const mine = [viewer.id, ...(viewer.teamIds ?? [])]
  return people(order).some((id) => id !== null && mine.includes(id))
}

/** Changing what was ordered, the dates and the customer: people who take orders. */
export function canEditOrder(viewer: OrderViewer, order: OrderPeople): boolean {
  return viewer.access.role === 'admin' || (viewer.access.ordersCreate && canSeeOrder(viewer, order))
}

/** The price, payments and balance: admins only. */
export const canSeeMoney = (viewer: Pick<OrderViewer, 'access'>): boolean => viewer.access.role === 'admin'

// ---------------------------------------------------------------------------
// What is typed on the form
// ---------------------------------------------------------------------------

export interface OrderItemInput {
  /** Set for a line that was already saved. */
  id?: string | null
  name: string
  size?: string | null
  description?: string | null
  qty: number
  /** Admin only; ignored from anyone else. */
  rate?: number | null
}

export interface OrderInput {
  /** Empty = the next number. Typed when it has to match the paper book. */
  order_no?: number | null
  order_date: string
  customer_delivery_date?: string | null
  factory_delivery_date?: string | null
  /** An existing customer, or empty to add one from the details below. */
  customer_id?: string | null
  customer_name: string
  customer_phone?: string | null
  address?: string | null
  city?: string | null
  state?: string | null
  department_id?: string | null
  taken_by?: string | null
  assigned_to?: string | null
  instructions?: string | null
  photos?: string[]
  items: OrderItemInput[]
}

/** The message to show when something on the form is not right, else null. */
export function orderProblem(input: OrderInput, { needsPhone = true } = {}): string | null {
  if (!text(input.customer_name, 200)) return 'Enter the customer’s name'
  if (needsPhone && (input.customer_phone ?? '').replace(/\D/g, '').length < 10) return 'Enter the customer’s mobile number (10 digits)'
  if (input.order_no != null && !(Number.isInteger(input.order_no) && input.order_no > 0 && input.order_no <= 9_999_999)) {
    return 'The order number must be a whole number'
  }
  if (!isDay(input.order_date)) return 'Choose the order date'
  if (input.customer_delivery_date && !isDay(input.customer_delivery_date)) return 'Choose a valid customer delivery date'
  if (input.factory_delivery_date && !isDay(input.factory_delivery_date)) return 'Choose a valid factory delivery date'
  if (input.customer_delivery_date && input.customer_delivery_date < input.order_date) return 'The customer delivery date is before the order date'
  if (input.factory_delivery_date && input.factory_delivery_date < input.order_date) return 'The factory delivery date is before the order date'
  if (!Array.isArray(input.items) || input.items.length === 0) return 'Add at least one item'
  if (input.items.length > 50) return 'An order can have 50 items at most'
  for (const item of input.items) {
    const name = text(item.name, 200)
    if (!name) return 'Every item needs a name'
    if (!(Number.isInteger(item.qty) && item.qty > 0 && item.qty <= 100_000)) return `The quantity of ${name} must be 1 or more`
    if (item.rate != null && !(Number.isFinite(item.rate) && item.rate >= 0)) return `The rate of ${name} must be 0 or more`
  }
  return null
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

export function itemsTotal(items: { qty: number; rate?: number | null }[]): number {
  return round2(items.reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.rate) || 0), 0))
}

export type OrderPaymentStatus = 'No price yet' | 'Unpaid' | 'Partly paid' | 'Paid'

export function orderBalance(total: number, payments: { amount: number }[]): { paid: number; due: number; status: OrderPaymentStatus } {
  const paid = round2(payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0))
  const due = round2(Math.max(0, total - paid))
  const status = total <= 0 ? 'No price yet' : due === 0 ? 'Paid' : paid > 0 ? 'Partly paid' : 'Unpaid'
  return { paid, due, status }
}

// ---------------------------------------------------------------------------
// Reminders: worked out from the dates each time, so they end by themselves
// ---------------------------------------------------------------------------

export interface DatedOrder {
  id: string
  order_no: number
  stage: string
  customer_name: string
  factory_delivery_date: string | null
  customer_delivery_date: string | null
}

export interface OrderReminder {
  /** Stable for a date, so "seen" can be remembered; a changed date is a new reminder. */
  id: string
  order_id: string
  kind: 'factory' | 'customer'
  due: string
  /** Below 0 = late. */
  days: number
  title: string
}

const when = (days: number, due: string): string =>
  days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} late` : days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : `due in ${days} days (${formatDaySlash(due)})`

/** Open orders whose factory or customer date is near or past, the most urgent first. */
export function orderReminders(
  orders: DatedOrder[],
  limits: { factoryDays: number; customerDays: number },
  today: string,
): OrderReminder[] {
  const reminders: OrderReminder[] = []
  for (const order of orders) {
    if (isClosed(order.stage)) continue
    const add = (kind: OrderReminder['kind'], due: string | null, limit: number) => {
      if (!due || due > addDays(today, limit)) return
      const days = daysBetween(today, due)
      reminders.push({
        id: `${kind}:${order.id}:${due}`,
        order_id: order.id,
        kind,
        due,
        days,
        title: `Order ${order.order_no}, ${order.customer_name}: ${kind === 'factory' ? 'factory' : 'customer'} delivery ${when(days, due)}`,
      })
    }
    add('factory', order.factory_delivery_date, limits.factoryDays)
    add('customer', order.customer_delivery_date, limits.customerDays)
  }
  return reminders.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title))
}

// ---------------------------------------------------------------------------
// Figures for the dashboard
// ---------------------------------------------------------------------------

export interface StatOrder extends DatedOrder {
  order_date: string
  department_id: string | null
}

export const DUE_SOON_DAYS = 7

/** Late: open, with a factory or customer date that has passed. Due: not late, with a date in the next 7 days. */
export function dueState(order: Pick<StatOrder, 'stage' | 'factory_delivery_date' | 'customer_delivery_date'>, today: string): 'late' | 'soon' | null {
  if (isClosed(order.stage)) return null
  const dates = [order.factory_delivery_date, order.customer_delivery_date].filter((date): date is string => date !== null)
  if (dates.some((date) => date < today)) return 'late'
  return dates.some((date) => date <= addDays(today, DUE_SOON_DAYS)) ? 'soon' : null
}

export interface OrderFigures {
  open: number
  late: number
  dueWeek: number
  stages: { stage: string; count: number }[]
  departments: { id: string | null; name: string; count: number; late: number }[]
  /** The last six months, oldest first; cancelled orders are not counted. */
  months: { month: string; count: number }[]
  next: { id: string; order_no: number; customer_name: string; stage: string; kind: 'factory' | 'customer'; due: string }[]
}

export function orderFigures(orders: StatOrder[], stages: string[], departments: { id: string; name: string }[], today: string): OrderFigures {
  const open = orders.filter((order) => !isClosed(order.stage))
  const late = open.filter((order) => dueState(order, today) === 'late')
  const [year, month] = today.split('-').map(Number)
  const months = Array.from({ length: 6 }, (_, index) => new Date(Date.UTC(year, month - 6 + index, 1)).toISOString().slice(0, 7))
  const inDepartment = (list: StatOrder[], id: string | null) =>
    list.filter((order) => (id === null ? !departments.some((d) => d.id === order.department_id) : order.department_id === id)).length
  // Each open order once, by the nearest date it has.
  const next = open.flatMap((order) => {
    const dates = [
      { kind: 'factory' as const, due: order.factory_delivery_date },
      { kind: 'customer' as const, due: order.customer_delivery_date },
    ].filter((date): date is { kind: 'factory' | 'customer'; due: string } => date.due !== null).sort((a, b) => a.due.localeCompare(b.due))
    return dates.length > 0 ? [{ id: order.id, order_no: order.order_no, customer_name: order.customer_name, stage: order.stage, ...dates[0] }] : []
  })
  return {
    open: open.length,
    late: late.length,
    dueWeek: open.filter((order) => dueState(order, today) === 'soon').length,
    stages: stages.filter((stage) => !isClosed(stage)).map((stage) => ({ stage, count: open.filter((order) => order.stage === stage).length })),
    departments: [...departments.map((d) => ({ ...d })), { id: null, name: 'No department' }]
      .map((d) => ({ id: d.id, name: d.name, count: inDepartment(open, d.id), late: inDepartment(late, d.id) }))
      .filter((d) => d.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    months: months.map((m) => ({ month: m, count: orders.filter((order) => order.stage !== CANCELLED_STAGE && order.order_date.startsWith(m)).length })),
    next: next.sort((a, b) => a.due.localeCompare(b.due) || a.order_no - b.order_no).slice(0, 6),
  }
}

export interface AlertPerson {
  id: string
  role: string
  /** The app_roles row behind their role. */
  role_id: string | null
}

/** Whether the admin's alert settings include this person for this order. */
export function isTold(alerts: OrderSettings['alerts'], order: OrderPeople, person: AlertPerson): boolean {
  if (alerts.notifyTakenBy && person.id === order.taken_by) return true
  if (alerts.notifyAssigned && person.id === order.assigned_to) return true
  if (person.role === 'admin') return alerts.notifyAdmins
  return person.role_id !== null && alerts.notifyRoles.includes(person.role_id)
}

/** Who is told about something that happened on an order. Never the person who did it. */
export function orderRecipients(input: {
  alerts: OrderSettings['alerts']
  event: OrderEvent
  actorId: string
  order: OrderPeople
  /** The staff; only people who can see the order are told. */
  staff: (AlertPerson & { canSee: boolean })[]
}): string[] {
  const { alerts, event, actorId, order, staff } = input
  if (!alerts.events.includes(event)) return []
  return staff
    .filter((person) => person.id !== actorId && person.canSee && isTold(alerts, order, person))
    // Money is for admins only, whatever the settings say.
    .filter((person) => event !== 'payment' || person.role === 'admin')
    .map((person) => person.id)
}

/** Browser storage: which pop-ups were shown today. The sign-in page clears it, so signing in shows them again. */
export const ALERTS_SHOWN_KEY = 'jb:order-alerts-shown:'
