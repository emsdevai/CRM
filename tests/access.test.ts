import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accessFor, canOpen, cleanTabs, firstPage, roleProblem, tabOfPath, type AppRole } from '../src/lib/access'

const role = (patch: Partial<AppRole> = {}): AppRole => ({
  id: 'r1', key: null, name: 'Office Guard', base_role: 'salesperson', tabs: ['hr'], max_discount_pct: 0, approval_above_pct: 0,
  orders_scope: 'own', orders_create: false, orders_customer: false, ...patch,
})

test('a custom role opens its ticked tabs and nothing else', () => {
  const access = accessFor({ role: 'salesperson', custom_role_id: 'r1' }, role({ tabs: ['orders', 'hr'] }))
  assert.equal(access.roleName, 'Office Guard')
  assert.deepEqual([canOpen(access, 'orders'), canOpen(access, 'invoices')], [true, false])
  assert.equal(firstPage(access), '/orders')
})

test('a custom role that cannot be read never opens more than HR', () => {
  assert.deepEqual(accessFor({ role: 'manager', custom_role_id: 'gone' }, null).tabs, ['hr'])
})

test('before the migration everyone keeps the tabs they have today', () => {
  assert.equal(canOpen(accessFor({ role: 'salesperson' }, null), 'analytics'), false)
  assert.equal(canOpen(accessFor({ role: 'salesperson' }, null), 'leads'), true)
  assert.equal(canOpen(accessFor({ role: 'manager' }, null), 'analytics'), true)
})

test('an admin cannot be limited by a role', () => {
  const access = accessFor({ role: 'admin', custom_role_id: 'r1' }, role())
  assert.equal(canOpen(access, 'invoices'), true)
  assert.equal(access.ordersScope, 'all')
})

test('unknown tabs are ignored and no tabs at all has its own page', () => {
  assert.deepEqual(cleanTabs(['admin', 'hr', 'hr', 7]), ['hr'])
  assert.equal(firstPage({ role: 'salesperson', tabs: [] }), '/no-access')
})

test('pages belong to their tab', () => {
  assert.equal(tabOfPath('/orders/abc/edit'), 'orders')
  assert.equal(tabOfPath('/ordersx'), null)
  assert.equal(tabOfPath('/admin'), null)
})

test('a role needs a name of its own, a tab and sensible limits', () => {
  const input = { name: 'Guard', tabs: ['hr'], max_discount_pct: 5, approval_above_pct: 5 }
  assert.equal(roleProblem(input), null)
  assert.match(roleProblem({ ...input, name: ' ' }) ?? '', /name/)
  assert.match(roleProblem({ ...input, name: 'ADMIN' }) ?? '', /built-in/)
  assert.match(roleProblem({ ...input, tabs: ['admin'] }) ?? '', /at least one tab/)
  assert.match(roleProblem({ ...input, max_discount_pct: 101 }) ?? '', /between 0 and 100/)
})
