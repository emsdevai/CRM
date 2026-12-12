import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computeDocumentTotals,
  documentExtraColumns,
  normalizeTaxType,
  parseTerms,
} from '../src/lib/document-totals'
import { chargesFromRecord, chargesToInput, resolveTaxChoice, termsToInput } from '../src/lib/document-charges'
import { computeQuotationTotals, renderQuotationHtml, DEFAULT_QUOTATION_COMPANY } from '../src/lib/documents/quotation-html'

const sofa = { qty: 2, unit_price: 10000, discount_pct: 10, gst_pct: 18 } // 18,000 taxable, 3,240 GST

test('without extra charges the totals are what they always were', () => {
  const t = computeDocumentTotals({ items: [sofa], freight: 500 })
  assert.equal(t.gross, 20000)
  assert.equal(t.discount, 2000)
  assert.equal(t.subTotal, 18000)
  assert.equal(t.gst, 3240)
  assert.equal(t.grandTotal, 18000 + 3240 + 500)
  assert.equal(t.uniformGstPct, 18)
})

test('extra charges sit before the Sub Total; GST is added on them only when a rate is set', () => {
  const withGst = computeDocumentTotals({ items: [sofa], extraCharges: 1000, extraChargesGstPct: 18 })
  assert.equal(withGst.subTotal, 19000)
  assert.equal(withGst.extraChargesGst, 180)
  assert.equal(withGst.gst, 3420)
  assert.equal(withGst.grandTotal, 19000 + 3420)
  assert.equal(withGst.uniformGstPct, 18)

  const withoutGst = computeDocumentTotals({ items: [sofa], extraCharges: 1000, extraChargesGstPct: 0 })
  assert.equal(withoutGst.subTotal, 19000)
  assert.equal(withoutGst.gst, 3240)
  assert.equal(withoutGst.grandTotal, 19000 + 3240)
  assert.equal(withoutGst.uniformGstPct, 18) // only what is taxed counts towards the rate shown
})

test('a different rate on the extra charges means no single rate is printed', () => {
  const t = computeDocumentTotals({ items: [sofa], extraCharges: 1000, extraChargesGstPct: 5 })
  assert.equal(t.uniformGstPct, null)
  assert.equal(t.gst, 3240 + 50)
})

test('bad or negative amounts are treated as nothing', () => {
  const t = computeDocumentTotals({ items: [sofa], extraCharges: -50, extraChargesGstPct: 18, freight: Number.NaN })
  assert.equal(t.extraCharges, 0)
  assert.equal(t.extraChargesGst, 0)
  assert.equal(t.freight, 0)
  assert.equal(t.grandTotal, 21240)
})

test('the stored columns and whether any of them was actually used', () => {
  const plain = computeDocumentTotals({ items: [sofa] })
  assert.deepEqual(documentExtraColumns({}, plain), {
    columns: { extra_charges: 0, extra_charges_gst_pct: 0, tax_type: null, terms: null },
    used: false,
  })
  const extra = computeDocumentTotals({ items: [sofa], extraCharges: 750, extraChargesGstPct: 18 })
  const saved = documentExtraColumns({ tax_type: 'inter', terms: '  Payment: 100% advance.  ' }, extra)
  assert.equal(saved.used, true)
  assert.deepEqual(saved.columns, {
    extra_charges: 750, extra_charges_gst_pct: 18, tax_type: 'inter', terms: 'Payment: 100% advance.',
  })
  assert.equal(normalizeTaxType('igst'), null)
})

test('the form value round-trips through the stored columns', () => {
  const value = chargesFromRecord({ extra_charges: 500, extra_charges_gst_pct: 12, tax_type: 'inter' })
  assert.deepEqual(value, { extraCharges: 500, extraGst: true, extraGstPct: 12, taxType: 'inter' })
  assert.deepEqual(chargesToInput(value), { extra_charges: 500, extra_charges_gst_pct: 12, tax_type: 'inter' })
  // nothing stored yet (migration not run): an empty form, automatic GST type
  assert.deepEqual(chargesFromRecord({}), { extraCharges: 0, extraGst: false, extraGstPct: 18, taxType: 'auto' })
  assert.deepEqual(chargesToInput(chargesFromRecord({})), { extra_charges: 0, extra_charges_gst_pct: 0, tax_type: null })
  // GST ticked but no amount: no rate is stored
  assert.equal(chargesToInput({ extraCharges: 0, extraGst: true, extraGstPct: 18, taxType: 'auto' }).extra_charges_gst_pct, 0)
})

test('GST type: the choice on the form wins, otherwise the customer’s state decides', () => {
  assert.deepEqual(resolveTaxChoice('inter', { state: 'Rajasthan' }), { interState: true, assumed: false, auto: false })
  assert.deepEqual(resolveTaxChoice('intra', { state: 'Gujarat' }), { interState: false, assumed: false, auto: false })
  assert.deepEqual(resolveTaxChoice('auto', { state: 'Gujarat' }), { interState: true, assumed: false, auto: true })
  assert.deepEqual(resolveTaxChoice('auto', { gstin: '08ABCDE1234F1Z5' }), { interState: false, assumed: false, auto: true })
  assert.deepEqual(resolveTaxChoice('auto', {}), { interState: false, assumed: true, auto: true })
})

test('terms: one per line, numbering dropped, nothing stored while they are the standard ones', () => {
  assert.deepEqual(parseTerms('1. GST Extra. 18%\n\n 2) Delivery: 15 days \nPayment: advance'), [
    'GST Extra. 18%', 'Delivery: 15 days', 'Payment: advance',
  ])
  assert.deepEqual(parseTerms(null), [])
  assert.equal(termsToInput('A\nB', 'A\nB'), null)
  assert.equal(termsToInput(' A\nB\n', 'A\nB'), null)
  assert.equal(termsToInput('A\nC', 'A\nB'), 'A\nC')
  assert.equal(termsToInput('', 'A\nB'), null)
})

const doc = (overrides: Record<string, unknown> = {}) =>
  renderQuotationHtml({
    quoteNo: 'JB/26-27/0042',
    date: '2026-12-13',
    party: { name: 'Cadila Pharma', city: 'Udaipur', state: 'Rajasthan' },
    items: [{ name: 'Office chair', description: 'Available in grey and black', ...sofa }],
    freight: 0,
    terms: ['Payment: 50% advance.'],
    company: DEFAULT_QUOTATION_COMPANY,
    gstMode: 'included',
    taxType: 'intra',
    ...overrides,
  } as Parameters<typeof renderQuotationHtml>[0])

test('the printed quotation shows Extra Charges, then Sub Total, then the taxes', () => {
  const html = doc({ extraCharges: 1000, extraChargesGstPct: 18 })
  const extraAt = html.indexOf('>Extra Charges<')
  const subAt = html.indexOf('>Sub Total<')
  const cgstAt = html.indexOf('>CGST 9%<')
  const grandAt = html.indexOf('>Grand Total<')
  assert.ok(extraAt > 0 && subAt > extraAt && cgstAt > subAt && grandAt > cgstAt, 'rows are in order')
  assert.match(html, />19,000</) // sub total
  assert.match(html, />1,710</) // CGST and SGST: half of 3,420 each
  assert.match(html, />22,420</) // grand total
  assert.equal(computeQuotationTotals([{ name: 'Sofa', ...sofa }], 0, { amount: 1000, gstPct: 18 }).grandTotal, 22420)
})

test('extra charges without GST are marked, and IGST is charged on the items only', () => {
  const html = doc({ extraCharges: 1000, extraChargesGstPct: 0, taxType: 'inter' })
  assert.match(html, /Extra Charges <span class="aside">\(no GST\)<\/span>/)
  assert.match(html, />IGST 18%<\/td><td>3,240</)
  assert.match(html, />22,240</)
})

test('a quotation without extra charges has no extra rows', () => {
  const html = doc()
  assert.doesNotMatch(html, /Extra Charges/)
  assert.doesNotMatch(html, />Sub Total</)
  assert.match(html, />21,240</)
})

test('the address in the footer opens Google Maps; the validity warning is gone', () => {
  const html = doc()
  assert.match(html, /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=/)
  assert.match(html, /href="tel:9785640409"/)
  assert.doesNotMatch(html, /valid for 7 days/i)
  const custom = doc({ company: { ...DEFAULT_QUOTATION_COMPANY, mapUrl: 'https://maps.app.goo.gl/abc123' } })
  assert.match(custom, /href="https:\/\/maps\.app\.goo\.gl\/abc123"/)
  const unsafe = doc({ company: { ...DEFAULT_QUOTATION_COMPANY, mapUrl: 'javascript:alert(1)' } })
  assert.doesNotMatch(unsafe, /javascript:alert/)
})
