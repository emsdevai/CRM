import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allStages, canEditOrder, canSeeMoney, canSeeOrder, cleanStages, DEFAULT_ORDER_SETTINGS, itemsTotal, orderBalance,
  orderProblem, orderRecipients, orderReminders, readOrderSettings, type OrderInput, type OrderViewer,
} from '../src/lib/orders'

const order = { taken_by: 'seller', assigned_to: 'worker', created_by: 'seller' }
const viewer = (id: string, patch: Partial<OrderViewer['access']> = {}, teamIds: string[] = []): OrderViewer => ({
  id, teamIds, access: { role: 'salesperson', ordersScope: 'own', ordersCreate: false, ordersCustomer: false, ...patch },
})

test('who sees, edits and sees the money of an order', () => {
  assert.equal(canSeeOrder(viewer('seller'), order), true)
  assert.equal(canSeeOrder(viewer('worker'), order), true)
  assert.equal(canSeeOrder(viewer('other'), order), false)
  assert.equal(canSeeOrder(viewer('boss', { role: 'manager' }, ['seller']), order), true)
  const factory = viewer('factory', { ordersScope: 'all' })
  assert.deepEqual([canSeeOrder(factory, order), canEditOrder(factory, order), canSeeMoney(factory)], [true, false, false])
  assert.equal(canEditOrder(viewer('seller', { ordersCreate: true }), order), true)
  assert.equal(canEditOrder(viewer('other', { ordersCreate: true }), order), false)
  assert.equal(canSeeMoney(viewer('m', { role: 'manager', ordersScope: 'all' })), false)
  assert.equal(canSeeMoney(viewer('a', { role: 'admin' })), true)
})

test('the paper form’s sums: 44,000 with 5,000 paid leaves 39,000', () => {
  assert.equal(itemsTotal([{ qty: 1, rate: 24000 }, { qty: 2, rate: 10000 }, { qty: 1, rate: null }]), 44000)
  assert.deepEqual(orderBalance(44000, [{ amount: 5000 }]), { paid: 5000, due: 39000, status: 'Partly paid' })
  assert.equal(orderBalance(44000, [{ amount: 44000 }]).status, 'Paid')
  assert.equal(orderBalance(44000, []).status, 'Unpaid')
  assert.equal(orderBalance(0, []).status, 'No price yet')
  assert.equal(orderBalance(0.3, [{ amount: 0.1 }, { amount: 0.2 }]).status, 'Paid')
})

const input = (patch: Partial<OrderInput> = {}): OrderInput => ({
  order_date: '2026-12-26', customer_name: 'Ramesh', customer_phone: '98290 12345', items: [{ name: 'Bed', qty: 1 }], ...patch,
})

test('what is missing on the form is said in words', () => {
  assert.equal(orderProblem(input()), null)
  assert.match(orderProblem(input({ customer_name: ' ' })) ?? '', /name/)
  assert.match(orderProblem(input({ customer_phone: '123' })) ?? '', /mobile/)
  assert.equal(orderProblem(input({ customer_phone: null }), { needsPhone: false }), null)
  assert.match(orderProblem(input({ order_date: '2026-02-30' })) ?? '', /order date/)
  assert.match(orderProblem(input({ factory_delivery_date: '2026-12-25' })) ?? '', /before the order date/)
  assert.match(orderProblem(input({ items: [] })) ?? '', /at least one item/)
  assert.match(orderProblem(input({ items: [{ name: 'Bed', qty: 0 }] })) ?? '', /quantity/)
  assert.match(orderProblem(input({ order_no: 1.5 })) ?? '', /whole number/)
})

test('reminders: late first, only within the chosen days, never for closed orders', () => {
  const dated = (id: string, stage: string, factory: string | null, customer: string | null) => ({
    id, order_no: 980, stage, customer_name: 'R', factory_delivery_date: factory, customer_delivery_date: customer,
  })
  const found = orderReminders(
    [
      dated('a', 'In Production', '2026-12-29', '2027-01-10'),
      dated('b', 'In Production', '2026-12-24', '2026-12-26'),
      dated('c', 'Delivered', '2026-12-20', '2026-12-20'),
      dated('d', 'Cancelled', '2026-12-20', '2026-12-20'),
      dated('e', 'In Production', '2026-12-30', null),
    ],
    { factoryDays: 3, customerDays: 0 }, '2026-12-26',
  )
  assert.deepEqual(found.map((r) => [r.order_id, r.kind, r.days]), [['b', 'factory', -2], ['b', 'customer', 0], ['a', 'factory', 3]])
  assert.match(found[0].title, /2 days late/)
})

test('the admin’s settings decide who is told; never the person who did it, nor someone who cannot see it', () => {
  const staff = [
    { id: 'admin', role: 'admin', role_id: null, canSee: true },
    { id: 'seller', role: 'salesperson', role_id: 's', canSee: true },
    { id: 'worker', role: 'salesperson', role_id: 'f', canSee: true },
    { id: 'other', role: 'salesperson', role_id: 'f', canSee: true },
    { id: 'hidden', role: 'salesperson', role_id: 'f', canSee: false },
  ]
  const alerts = { ...DEFAULT_ORDER_SETTINGS.alerts, notifyRoles: ['f'] }
  const told = (patch: Partial<typeof alerts> = {}, actorId = 'seller') =>
    orderRecipients({ alerts: { ...alerts, ...patch }, event: 'stage', actorId, order, staff })
  assert.deepEqual(told(), ['admin', 'worker', 'other'])
  assert.deepEqual(told({ notifyAdmins: false, notifyRoles: [] }), ['worker'])
  assert.deepEqual(told({}, 'admin'), ['seller', 'worker', 'other'])
  assert.deepEqual(told({ events: ['note'] }), [])
})

test('stages keep their fixed ends, and damaged settings are repaired', () => {
  assert.deepEqual(cleanStages(['Polish', ' polish ', 'delivered', '', 4]), ['Polish'])
  const settings = readOrderSettings({ startNumber: '981', middleStages: ['Polish'], alerts: { factoryDays: 999, notifyAdmins: 'no' } })
  assert.equal(settings.startNumber, 981)
  assert.equal(settings.alerts.factoryDays, DEFAULT_ORDER_SETTINGS.alerts.factoryDays)
  assert.equal(settings.alerts.notifyAdmins, true)
  assert.deepEqual(allStages(settings), ['Order Placed', 'Polish', 'Delivered', 'Cancelled'])
  assert.deepEqual(readOrderSettings(undefined), DEFAULT_ORDER_SETTINGS)
})
