import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatInvoiceNo, nextInvoiceSequence, parseInvoiceSequence } from '../src/lib/invoice-number'

test('the running number is read from the end of an invoice number', () => {
  assert.equal(parseInvoiceSequence('JB/2026/1042'), 1042)
  assert.equal(parseInvoiceSequence('JB/2026/10005'), 10005)
  assert.equal(parseInvoiceSequence('DRAFT'), null)
  assert.equal(parseInvoiceSequence(null), null)
})

test('the next number is one above the highest in use, whatever the order or year', () => {
  assert.equal(nextInvoiceSequence([]), 1001)
  assert.equal(nextInvoiceSequence(['JB/2026/1001', 'JB/2026/1003', 'JB/2025/1002']), 1004)
  // a deleted invoice in the middle must not cause a number to be reused
  assert.equal(nextInvoiceSequence(['JB/2026/1001', 'JB/2026/1005']), 1006)
  assert.equal(nextInvoiceSequence(['JB/2026/9999', null, 'odd']), 10000)
})

test('invoice numbers keep the JB/year/number format', () => {
  assert.equal(formatInvoiceNo('2026', 1004), 'JB/2026/1004')
  assert.equal(formatInvoiceNo(2027, 10000), 'JB/2027/10000')
})
