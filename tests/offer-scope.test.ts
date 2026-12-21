import assert from 'node:assert/strict'
import { test } from 'node:test'
import { offerAppliesTo, offerScopeLabel } from '../src/lib/offers'

const sofaWooden = { category: 'Living Room', subcategory: 'Sofa', family: 'Wooden' }

test('an offer with no scope applies to everything', () => {
  assert.equal(offerAppliesTo({}, sofaWooden), true)
})

test('a category offer covers every subcategory and material in it', () => {
  assert.equal(offerAppliesTo({ category: 'Living Room' }, sofaWooden), true)
  assert.equal(offerAppliesTo({ category: 'Bedroom' }, sofaWooden), false)
})

test('a subcategory offer covers only that subcategory', () => {
  assert.equal(offerAppliesTo({ category: 'Living Room', subcategory: 'Sofa' }, sofaWooden), true)
  assert.equal(offerAppliesTo({ category: 'Living Room', subcategory: 'Coffee Table' }, sofaWooden), false)
})

test('a material offer covers only that material', () => {
  assert.equal(offerAppliesTo({ family: 'Wooden' }, sofaWooden), true)
  assert.equal(offerAppliesTo({ family: 'Upholstery' }, sofaWooden), false)
})

test('all three levels must match together', () => {
  assert.equal(offerAppliesTo({ category: 'Living Room', subcategory: 'Sofa', family: 'Upholstery' }, sofaWooden), false)
})

test('the scope label reads from the widest level to the narrowest', () => {
  assert.equal(offerScopeLabel({ category: 'Living Room', subcategory: 'Sofa', family: 'Wooden' }), 'Living Room › Sofa · Wooden')
  assert.equal(offerScopeLabel({}), '')
})
