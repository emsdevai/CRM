import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeLists, DEFAULT_LISTS, gstOf, readLists, subcategoriesOf, withCurrent, type ListChange } from '../src/lib/lists'

const change = (input: ListChange, from = DEFAULT_LISTS) => changeLists(from, input)

test('the client’s new subcategories are there from the start, and Outdoor starts at 18%', () => {
  assert.ok(subcategoriesOf(DEFAULT_LISTS, 'Dining').includes('Dining Set'))
  assert.ok(subcategoriesOf(DEFAULT_LISTS, 'Bedroom').includes('Bedside Table'))
  assert.ok(subcategoriesOf(DEFAULT_LISTS, 'Bedroom').includes('Bed with Side Table'))
  assert.ok(subcategoriesOf(DEFAULT_LISTS, 'Office').includes('Office Set'))
  assert.ok(DEFAULT_LISTS.categories.every((category) => category.gst === 18))
})

test('add, rename and remove a subcategory, whatever capitals are typed', () => {
  const added = change({ action: 'add', kind: 'subcategory', category: 'dining', name: '  Bar   Stool ' })
  assert.ok(subcategoriesOf(added.lists!, 'Dining').includes('Bar Stool'))
  const renamed = change({ action: 'rename', kind: 'subcategory', category: 'Dining', name: 'BAR STOOL', newName: 'Bar Chair' }, added.lists)
  assert.ok(subcategoriesOf(renamed.lists!, 'Dining').includes('Bar Chair'))
  const removed = change({ action: 'remove', kind: 'subcategory', category: 'Dining', name: 'Bar Chair' }, renamed.lists)
  assert.deepEqual(removed.lists, DEFAULT_LISTS)
})

test('a change never touches the list it was given', () => {
  const before = JSON.stringify(DEFAULT_LISTS)
  change({ action: 'set_gst', kind: 'category', name: 'Outdoor', gst: 5 })
  change({ action: 'add', kind: 'subcategory', category: 'Office', name: 'New' })
  assert.equal(JSON.stringify(DEFAULT_LISTS), before)
})

test('GST can be set per category', () => {
  const { lists } = change({ action: 'set_gst', kind: 'category', name: 'Outdoor', gst: 12 })
  assert.equal(gstOf(lists!, 'Outdoor'), 12)
  assert.match(change({ action: 'set_gst', kind: 'category', name: 'Outdoor', gst: 120 }).error ?? '', /between 0 and 100/)
  assert.equal(gstOf(DEFAULT_LISTS, 'Something else'), 18)
})

test('mistakes are explained instead of saved', () => {
  assert.match(change({ action: 'add', kind: 'category', name: 'outdoor' }).error ?? '', /already there/)
  assert.match(change({ action: 'add', kind: 'subcategory', name: 'X' }).error ?? '', /which category/)
  assert.match(change({ action: 'add', kind: 'material', name: '  ' }).error ?? '', /Type a name/)
  assert.match(change({ action: 'rename', kind: 'category', name: 'Outdoor', newName: 'Office' }).error ?? '', /already in the list/)
  assert.match(change({ action: 'remove', kind: 'product_type', name: DEFAULT_LISTS.productTypes[0] }).error ?? '', /cannot be changed/)
})

test('damaged or missing settings fall back to the built-in lists', () => {
  assert.deepEqual(readLists(null), DEFAULT_LISTS)
  const lists = readLists({ categories: [{ name: 'Outdoor', gst: 'abc', subcategories: ['A', 'a', 3] }, null], materials: [] })
  assert.deepEqual(lists.categories, [{ name: 'Outdoor', gst: 18, subcategories: ['A'] }])
  assert.deepEqual(lists.materials, DEFAULT_LISTS.materials)
})

test('a record keeps a value that has left the list', () => {
  assert.deepEqual(withCurrent(['A'], 'Old'), ['A', 'Old'])
  assert.deepEqual(withCurrent(['A'], 'A'), ['A'])
  assert.deepEqual(withCurrent(['A'], null), ['A'])
})
