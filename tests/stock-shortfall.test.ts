import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deletedProductError, findShortfalls, shortfallMessage, unitsAlreadyCounted, type ShortfallProduct } from '../src/lib/stock'

const products: ShortfallProduct[] = [
  { id: 'a', name: 'Chair', stock: 5, type: 'existing' },
  { id: 'b', name: 'Table', stock: 0, type: 'existing' },
  { id: 'c', name: 'Made to order', stock: 0, type: 'customized' },
  { id: 'd', name: 'Lamp', stock: null, type: 'new' },
]

test('an item with enough stock passes', () => {
  assert.deepEqual(findShortfalls(products, [{ product_id: 'a', qty: 5 }]), [])
})

test('asking for more than the shelf has is a shortfall', () => {
  assert.deepEqual(findShortfalls(products, [{ product_id: 'a', qty: 6 }]), [
    { name: 'Chair', requested: 6, available: 5 },
  ])
})

test('an out-of-stock item is blocked', () => {
  assert.deepEqual(findShortfalls(products, [{ product_id: 'b', qty: 1 }]), [
    { name: 'Table', requested: 1, available: 0 },
  ])
})

test('made-to-order items are never blocked', () => {
  assert.deepEqual(findShortfalls(products, [{ product_id: 'c', qty: 10 }]), [])
  assert.deepEqual(findShortfalls(products, [{ product_id: 'b', qty: 1, is_custom: true }]), [])
})

test('a null stock counts as none on the shelf', () => {
  assert.equal(findShortfalls(products, [{ product_id: 'd', qty: 1 }])[0].available, 0)
})

test('the same product on several lines is added up', () => {
  const short = findShortfalls(products, [
    { product_id: 'a', qty: 3 },
    { product_id: 'a', qty: 3 },
  ])
  assert.deepEqual(short, [{ name: 'Chair', requested: 6, available: 5 }])
})

test('a document keeps the units it already holds when it is saved again', () => {
  // 5 on the shelf + 2 already held by this document = 7 available
  assert.deepEqual(findShortfalls(products, [{ product_id: 'a', qty: 7 }], [{ product_id: 'a', units: 2 }]), [])
  assert.equal(findShortfalls(products, [{ product_id: 'a', qty: 8 }], [{ product_id: 'a', units: 2 }]).length, 1)
})

test('zero or missing quantities and blank lines are ignored', () => {
  assert.deepEqual(findShortfalls(products, [{ product_id: 'b', qty: 0 }, { product_id: null, qty: 4 }]), [])
})

test('the message names each short item and says what to do', () => {
  const message = shortfallMessage([
    { name: 'Table', requested: 1, available: 0 },
    { name: 'Chair', requested: 6, available: 5 },
  ])
  assert.match(message, /Table is out of stock/)
  assert.match(message, /Chair: only 5 in stock, 6 asked/)
})

// Sold 3 when the shelf had only 1; the shelf is now empty.
const soldShort = unitsAlreadyCounted([{ product_id: 'b', qty: 3, stock_taken: 1 }])

test('an invoice that took less stock than it sold can be saved again', () => {
  assert.deepEqual(findShortfalls(products, [{ product_id: 'b', qty: 3 }], soldShort), [])
  assert.deepEqual(findShortfalls(products, [{ product_id: 'b', qty: 2 }], soldShort), [])
})

test('adding units to that invoice, or another product, still needs stock', () => {
  assert.equal(findShortfalls(products, [{ product_id: 'b', qty: 4 }], soldShort).length, 1)
  assert.equal(findShortfalls(products, [{ product_id: 'a', qty: 6 }], soldShort).length, 1)
})

test('a line whose product was deleted is named, with what to do', () => {
  const lines = [{ product_id: 'a', name: 'Chair' }, { product_id: 'gone', name: 'Old Desk' }, { product_id: 'gone', name: 'Old Desk' }]
  assert.match(deletedProductError(lines, ['a']) ?? '', /^Old Desk is no longer in the inventory\. Remove it/)
  assert.match(
    deletedProductError([...lines, { product_id: 'gone2', name: ' ' }], ['a']) ?? '',
    /inventory: Old Desk, An item\. Remove them/,
  )
})

test('products that exist and custom items without a product can be saved', () => {
  assert.equal(deletedProductError([{ product_id: 'a', name: 'Chair' }, { product_id: null, name: 'Fitting' }], ['a']), null)
  assert.equal(deletedProductError([], []), null)
})
