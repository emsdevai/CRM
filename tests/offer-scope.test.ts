import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bestOffer, offerAppliesTo, offerDiscountPct, offerScopeLabel } from '../src/lib/offers'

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

const percent = (discount_value: number, scope = {}) => ({ discount_type: 'percentage', discount_value, ...scope })
const coffeeTable = { category: 'Living Room', subcategory: 'Coffee Table', family: 'Wooden', price: 1000 }
const sofa = { ...sofaWooden, price: 1000 }

test('a sofa offer does not discount other products in the category', () => {
  const offers = [percent(20, { category: 'Living Room', subcategory: 'Sofa' })]
  assert.equal(bestOffer(offers, coffeeTable), null)
  assert.equal(bestOffer(offers, sofa), offers[0])
})

test('the narrowest matching offer wins, wherever it is in the list', () => {
  const wide = percent(30, { category: 'Living Room' })
  const narrow = percent(10, { category: 'Living Room', subcategory: 'Sofa' })
  assert.equal(bestOffer([wide, narrow], sofa), narrow)
  assert.equal(bestOffer([narrow, wide], sofa), narrow)
  assert.equal(bestOffer([narrow, wide], coffeeTable), wide)
})

test('between equally narrow offers the bigger discount wins, then the first', () => {
  const small = percent(5)
  const flat = { discount_type: 'flat', discount_value: 100 }
  assert.equal(bestOffer([small, flat], sofa), flat)
  assert.equal(bestOffer([flat, small], { ...sofa, price: 10000 }), small)
  const same = percent(5)
  assert.equal(bestOffer([small, same], sofa), small)
})

test('an offer with no discount never hides one that has a discount', () => {
  const notice = { category: 'Living Room', subcategory: 'Sofa' }
  const wide = percent(10, { category: 'Living Room' })
  assert.equal(bestOffer<typeof notice | typeof wide>([notice, wide], sofa), wide)
  assert.equal(bestOffer([notice], sofa), notice)
})

test('a flat discount becomes a percentage of the price, never above 100', () => {
  assert.equal(offerDiscountPct({ discount_type: 'flat', discount_value: 500 }, 3000), 16.67)
  assert.equal(offerDiscountPct({ discount_type: 'flat', discount_value: 5000 }, 3000), 100)
  assert.equal(offerDiscountPct({ discount_type: 'flat', discount_value: 500 }, 0), 0)
  assert.equal(offerDiscountPct({}, 3000), 0)
})
