import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanLeadDraft, leadDraftSchema } from '../src/lib/ai/lead-draft'

const CATEGORIES = ['Living Room', 'Bedroom', 'Office']
const SOURCES = ['Walk-in', 'Referral', 'WhatsApp']

test('a full answer from the model is tidied into form values', () => {
  const draft = cleanLeadDraft(
    {
      name: '  Ramesh   Sharma ',
      phone: '+91 98290-12345',
      email: 'Ramesh@Example.com',
      city: 'Udaipur',
      state: 'Rajasthan',
      address: 'Hiran Magri Sector 4',
      source: 'walk-in',
      interested_categories: ['living room', 'Office'],
      estimated_value: 150000.4,
      notes: 'Wants an L-shape sofa in grey.\nCall back on Monday.',
    },
    CATEGORIES,
    SOURCES,
  )
  assert.deepEqual(draft, {
    name: 'Ramesh Sharma',
    phone: '9829012345',
    email: 'ramesh@example.com',
    city: 'Udaipur',
    state: 'Rajasthan',
    address: 'Hiran Magri Sector 4',
    source: 'Walk-in',
    interested_categories: ['Living Room', 'Office'],
    estimated_value: 150000,
    notes: 'Wants an L-shape sofa in grey. Call back on Monday.',
  })
})

test('empty, unknown and implausible values are left out, so they overwrite nothing', () => {
  const draft = cleanLeadDraft(
    {
      name: '',
      phone: '12345',
      email: 'not-an-email',
      city: '',
      source: 'Billboard',
      interested_categories: ['Garden'],
      estimated_value: 0,
      notes: '   ',
    },
    CATEGORIES,
    SOURCES,
  )
  assert.deepEqual(draft, {})
})

test('phone numbers lose the leading 0 or 91, and wrong types are ignored', () => {
  assert.equal(cleanLeadDraft({ phone: '09829012345' }, CATEGORIES, SOURCES).phone, '9829012345')
  assert.equal(cleanLeadDraft({ phone: '919829012345' }, CATEGORIES, SOURCES).phone, '9829012345')
  assert.deepEqual(cleanLeadDraft({ name: 42, estimated_value: 'abc', interested_categories: 'Bedroom' }, CATEGORIES, SOURCES), {})
  assert.deepEqual(cleanLeadDraft(null, CATEGORIES, SOURCES), {})
  assert.deepEqual(cleanLeadDraft('Ramesh', CATEGORIES, SOURCES), {})
  assert.deepEqual(cleanLeadDraft([{ name: 'x' }], CATEGORIES, SOURCES), {})
})

test('very long text is capped', () => {
  const draft = cleanLeadDraft({ name: 'a'.repeat(500), notes: 'b'.repeat(5000) }, CATEGORIES, SOURCES)
  assert.equal(draft.name?.length, 120)
  assert.equal(draft.notes?.length, 600)
})

test('the schema lists every field as required and offers only the known choices', () => {
  const schema = leadDraftSchema(CATEGORIES, SOURCES)
  assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort())
  assert.equal(schema.additionalProperties, false)
  assert.deepEqual(schema.properties.source.enum, ['', ...SOURCES])
  assert.deepEqual(schema.properties.interested_categories.items.enum, CATEGORIES)
})
