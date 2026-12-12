import test from 'node:test'
import assert from 'node:assert/strict'
import { canEditLead } from '../src/lib/lead-access'

const admin = { role: 'admin' as const, userId: 'a' }
const manager = { role: 'manager' as const, userId: 'm', teamIds: ['s1'] }
const s1 = { role: 'salesperson' as const, userId: 's1' }

test('admin can change any lead, assigned or not', () => {
  assert.equal(canEditLead(admin, 's1'), true)
  assert.equal(canEditLead(admin, null), true)
})

test('salesperson can change only the leads assigned to them', () => {
  assert.equal(canEditLead(s1, 's1'), true)
  assert.equal(canEditLead(s1, 's2'), false)
  assert.equal(canEditLead(s1, null), false)
  assert.equal(canEditLead(s1, undefined), false)
})

test('manager can change their own leads and their team\'s, not another team\'s', () => {
  assert.equal(canEditLead(manager, 'm'), true)
  assert.equal(canEditLead(manager, 's1'), true)
  assert.equal(canEditLead(manager, 's2'), false)
  assert.equal(canEditLead(manager, null), false)
})

test('a salesperson is not given team rights even if team ids are passed', () => {
  assert.equal(canEditLead({ ...s1, teamIds: ['s2'] }, 's2'), false)
})
