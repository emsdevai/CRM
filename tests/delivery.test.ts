import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dueLabel, getDeliveryBucket, isDeliveryStatus } from '../src/lib/delivery'

const TODAY = '2026-12-12' // Saturday; the week ends Sunday the 13th

const open = (date: string | null, status = 'Pending') => ({
  delivery_status: status,
  expected_delivery_date: date,
})

test('orders are bucketed by urgency', () => {
  assert.equal(getDeliveryBucket(open('2026-12-11'), TODAY), 'overdue')
  assert.equal(getDeliveryBucket(open('2026-12-12'), TODAY), 'today')
  assert.equal(getDeliveryBucket(open('2026-12-13'), TODAY), 'this_week')
  assert.equal(getDeliveryBucket(open('2026-12-14'), TODAY), 'later')
  assert.equal(getDeliveryBucket(open(null), TODAY), 'unscheduled')
})

test('a delivered order is never overdue, whatever its date', () => {
  assert.equal(getDeliveryBucket(open('2026-11-01', 'Delivered'), TODAY), 'delivered')
})

test('due labels read naturally', () => {
  assert.equal(dueLabel('2026-12-09', TODAY), '3 days overdue')
  assert.equal(dueLabel('2026-12-11', TODAY), '1 day overdue')
  assert.equal(dueLabel('2026-12-12', TODAY), 'Due today')
  assert.equal(dueLabel('2026-12-13', TODAY), 'Due tomorrow')
  assert.equal(dueLabel('2026-12-17', TODAY), 'In 5 days')
  assert.equal(dueLabel(null, TODAY), 'No date set')
})

test('only known delivery statuses are accepted', () => {
  assert.equal(isDeliveryStatus('Out for Delivery'), true)
  assert.equal(isDeliveryStatus('Shipped'), false)
  assert.equal(isDeliveryStatus(null), false)
})
