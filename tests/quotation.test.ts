import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_QUOTATION_COMPANY,
  DEFAULT_QUOTATION_TERMS,
  computeQuotationTotals,
  renderQuotationHtml,
  type QuotationDocInput,
} from '../src/lib/documents/quotation-html'
import { quotationLabel } from '../src/lib/quotation'

const base: QuotationDocInput = {
  quoteNo: '57/26-27',
  date: '2025-05-29',
  party: { name: 'Cadila', city: 'Udaipur' },
  items: [
    { name: 'FT - Fedo (Medium Back)', description: 'Available in grey & black', qty: 1, unit_price: 6750, gst_pct: 18 },
    { name: 'FT - Jazz (Medium Back)', description: 'Available in grey & black', qty: 1, unit_price: 6100, gst_pct: 18 },
  ],
  freight: 0,
  terms: DEFAULT_QUOTATION_TERMS,
  company: DEFAULT_QUOTATION_COMPANY,
  gstMode: 'extra',
}

test('totals: discount comes off before GST, freight is added after', () => {
  const totals = computeQuotationTotals(
    [
      { name: 'Sofa', qty: 12, unit_price: 45500.5, discount_pct: 10, gst_pct: 18 },
      { name: 'Chair', qty: 1, unit_price: 6750, gst_pct: 18 },
    ],
    500,
  )
  assert.equal(Math.round(totals.total * 100) / 100, 498155.4)
  assert.equal(Math.round(totals.gst * 100) / 100, 89667.97)
  assert.equal(Math.round(totals.subTotal * 100) / 100, 498655.4)
  assert.equal(Math.round(totals.grandTotal * 100) / 100, 588323.37)
  assert.equal(totals.uniformGstPct, 18)
})

test('mixed GST rates are not labelled with a single percentage', () => {
  const totals = computeQuotationTotals(
    [
      { name: 'A', qty: 1, unit_price: 100, gst_pct: 18 },
      { name: 'B', qty: 1, unit_price: 100, gst_pct: 12 },
    ],
    0,
  )
  assert.equal(totals.uniformGstPct, null)
  assert.equal(totals.gst, 30)
})

test('GST-extra layout matches the company format', () => {
  const html = renderQuotationHtml(base)
  assert.match(html, /Q\. No\./)
  assert.match(html, /57\/26-27/)
  assert.match(html, /29\/05\/2025/)
  assert.match(html, /CGST 9%<\/td><td>EXTRA/)
  assert.match(html, /Sub Total<\/td><td>12,850/)
  assert.match(html, /GST Extra\. 18%/)
  assert.doesNotMatch(html, /Grand Total/)
})

test('GST-included layout shows amounts and drops the "GST Extra" term', () => {
  const html = renderQuotationHtml({ ...base, gstMode: 'included' })
  assert.match(html, /CGST 9%<\/td><td>1,156\.50/)
  assert.match(html, /Grand Total<\/td><td>15,163/)
  assert.doesNotMatch(html, /GST Extra\. 18%/)
})

test('customer-entered text cannot inject markup', () => {
  const html = renderQuotationHtml({
    ...base,
    party: { name: '<img src=x onerror=alert(1)>' },
    notes: '</div><script>alert(2)</script>',
    items: [{ name: '"><script>alert(3)</script>', imageSrc: 'javascript:alert(4)', qty: 1, unit_price: 10 }],
  })
  assert.doesNotMatch(html, /<script>alert/)
  assert.doesNotMatch(html, /<img src=x/)
  assert.doesNotMatch(html, /javascript:alert/)
  assert.match(html, /&lt;script&gt;alert\(3\)/)
})

test('quotation label prefers the real number and falls back to a short id', () => {
  assert.equal(quotationLabel({ id: 'abcdef12-0000-0000-0000-000000000000', quote_no: '57/26-27' }), '57/26-27')
  assert.equal(quotationLabel({ id: 'abcdef12-0000-0000-0000-000000000000', quote_no: null }), 'ABCDEF12')
  assert.equal(quotationLabel({ id: 'abcdef12-0000-0000-0000-000000000000' }), 'ABCDEF12')
})
