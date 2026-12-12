import assert from 'node:assert/strict'
import { test } from 'node:test'
import { carryTaken, holdsStock, sameQuantities, unitsTaken, unitsToReturn } from '../src/lib/stock'

test('a sale takes what was asked for, but never more than is on the shelf', () => {
  assert.equal(unitsTaken(5, 2), 2)
  assert.equal(unitsTaken(1, 3), 1)
  assert.equal(unitsTaken(0, 3), 0)
  assert.equal(unitsTaken(null, 3), 0)
  assert.equal(unitsTaken(-2, 3), 0)
})

test('reversing a sale gives back exactly what it took', () => {
  assert.equal(unitsToReturn({ product_id: 'p', qty: 3, stock_taken: 1 }), 1)
  assert.equal(unitsToReturn({ product_id: 'p', qty: 3, stock_taken: 0 }), 0)
  // never more than the line sold, whatever was written on it
  assert.equal(unitsToReturn({ product_id: 'p', qty: 2, stock_taken: 9 }), 2)
})

test('an older line with nothing recorded gives back its quantity, except made-to-order products', () => {
  assert.equal(unitsToReturn({ product_id: 'p', qty: 2, stock_taken: null }, 'existing'), 2)
  assert.equal(unitsToReturn({ product_id: 'p', qty: 2 }, null), 2)
  assert.equal(unitsToReturn({ product_id: 'p', qty: 2, stock_taken: null }, 'customized'), 0)
})

test('take then return leaves the shelf as it was, also when the sale was for more than the stock', () => {
  for (const [stock, qty] of [[5, 2], [1, 3], [0, 4], [3, 3]] as const) {
    const taken = unitsTaken(stock, qty)
    const after = stock - taken
    assert.equal(after + unitsToReturn({ product_id: 'p', qty, stock_taken: taken }), stock)
  }
})

test('saving an invoice again with the same quantities is not a stock change', () => {
  const before = [{ product_id: 'a', qty: 2 }, { product_id: 'b', qty: 1 }, { product_id: null, qty: 4 }]
  assert.equal(sameQuantities(before, [{ product_id: 'b', qty: 1 }, { product_id: 'a', qty: 2 }]), true)
  // split over two lines is still the same quantity
  assert.equal(sameQuantities(before, [{ product_id: 'a', qty: 1 }, { product_id: 'a', qty: 1 }, { product_id: 'b', qty: 1 }]), true)
  assert.equal(sameQuantities(before, [{ product_id: 'a', qty: 3 }, { product_id: 'b', qty: 1 }]), false)
  assert.equal(sameQuantities(before, [{ product_id: 'a', qty: 2 }]), false)
  assert.equal(sameQuantities(before, [...before, { product_id: 'c', qty: 1 }]), false)
})

test('what a product took is carried over to the rewritten lines, once', () => {
  const before = [
    { product_id: 'a', qty: 2, stock_taken: 2 },
    { product_id: 'a', qty: 1, stock_taken: 0 },
    { product_id: 'old', qty: 1, stock_taken: null },
    { product_id: null, qty: 1 },
  ]
  const after = [
    { product_id: 'a', qty: 3 },
    { product_id: 'a', qty: 0 },
    { product_id: 'old', qty: 1 },
    { product_id: null, qty: 1 },
  ]
  assert.deepEqual(carryTaken(before, after), [2, 0, null, null])
})

test('only a sent quotation holds stock', () => {
  assert.equal(holdsStock('Sent'), true)
  for (const stage of ['Draft', 'Pending Approval', 'Converted', 'Rejected', null, undefined]) {
    assert.equal(holdsStock(stage), false)
  }
})

test('a hold released gives back exactly what it held', () => {
  // 3 wanted, 1 on the shelf: 1 held, and 1 comes back on cancel
  const held = unitsTaken(1, 3)
  assert.equal(held, 1)
  assert.equal(unitsToReturn({ product_id: 'p', qty: 3, stock_taken: held }), 1)
})
