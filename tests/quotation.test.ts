import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_QUOTATION_COMPANY,
  DEFAULT_QUOTATION_TERMS,
  computeQuotationTotals,
  renderQuotationHtml,
  type QuotationDocInput,
} from '../src/lib/documents/quotation-html'
import { gstInclusiveTerm, parseGstView, resolveGstView, withGstView } from '../src/lib/gst-view'
import { quotationDay, quotationLabel } from '../src/lib/quotation'
import { resolveGstSupply, stateCodeFromGstin, stateCodeFromName } from '../src/lib/gst'
import { documentImage } from '../src/lib/utils/document-image'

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

test('GST-amounts layout shows the amounts and keeps the "GST Extra" term', () => {
  const html = renderQuotationHtml({ ...base, gstMode: 'included' })
  assert.match(html, /CGST 9%<\/td><td>1,156\.50/)
  assert.match(html, /Grand Total<\/td><td>15,163/)
  assert.match(html, /GST Extra\. 18%/)
})

test('GST-inclusive layout: prices carry the GST and reach the same Grand Total', () => {
  const html = renderQuotationHtml({ ...base, gstMode: 'inclusive' })
  assert.match(html, />7,965</) // 6,750 with 18%
  assert.match(html, />Inclusive<\/td>/)
  assert.match(html, /<td>Total<\/td><td>15,163/)
  assert.match(html, /CGST 9%<\/td><td>INCLUSIVE/)
  assert.match(html, /SGST 9%<\/td><td>INCLUSIVE/)
  assert.match(html, /Grand Total<\/td><td>15,163/)
  assert.match(html, /GST Inclusive\. 18%/)
  assert.doesNotMatch(html, /GST Extra\. 18%/)
  assert.doesNotMatch(html, /<td>EXTRA|>Extra<\/td>/)
  assert.match(renderQuotationHtml({ ...base, gstMode: 'inclusive', taxType: 'inter' }), /IGST 18%<\/td><td>INCLUSIVE/)
})

test('GST-inclusive layout adds up with discount, mixed rates, extra charges and freight', () => {
  const input: QuotationDocInput = {
    ...base,
    items: [
      { name: 'Sofa', qty: 2, unit_price: 10000, discount_pct: 10, gst_pct: 18 },
      { name: 'Lamp', qty: 1, unit_price: 1000, gst_pct: 0 },
    ],
    extraCharges: 1000,
    extraChargesGstPct: 12,
    freight: 500,
  }
  const html = renderQuotationHtml({ ...input, gstMode: 'inclusive' })
  assert.match(html, /Amount<\/td><td>24,600/)
  assert.match(html, /Discount<\/td><td>- 2,360/)
  assert.match(html, /<td>Total<\/td><td>22,240/)
  assert.match(html, /Extra Charges<\/td><td>1,120/)
  assert.match(html, /Sub Total<\/td><td>23,360/)
  assert.match(html, /Freight<\/td><td>500/)
  assert.match(html, /Grand Total<\/td><td>23,860/)
  assert.match(renderQuotationHtml({ ...input, gstMode: 'included' }), /Grand Total<\/td><td>23,860/)
})

test('an inclusive quotation without any GST does not claim to include it', () => {
  const html = renderQuotationHtml({ ...base, gstMode: 'inclusive', items: [{ name: 'A', qty: 1, unit_price: 100, gst_pct: 0 }] })
  assert.doesNotMatch(html, /INCLUSIVE|>Inclusive</)
})

test('only the GST term changes to inclusive', () => {
  assert.equal(gstInclusiveTerm('GST Extra. 18%'), 'GST Inclusive. 18%')
  assert.equal(gstInclusiveTerm('GST EXTRA 18%'), 'GST INCLUSIVE 18%')
  assert.equal(gstInclusiveTerm('GST @ 18% extra'), 'GST @ 18% inclusive')
  assert.equal(gstInclusiveTerm('GST will be extra'), 'GST will be inclusive')
  for (const term of ['Freight extra', 'GST 18% & freight extra', 'GST 18%. Extra charges for packing', 'Payment: 50% Adv']) {
    assert.equal(gstInclusiveTerm(term), term)
  }
})

test('staff can switch between the three GST views; customers cannot', () => {
  const staff = renderQuotationHtml({ ...base, gstMode: 'inclusive', taxType: 'inter' })
  for (const view of ['included', 'extra', 'inclusive']) assert.ok(staff.includes(`href="?gst=${view}&amp;tax=igst"`), view)
  assert.match(staff, /class="on" aria-current="true">GST Inclusive</)
  const customer = renderQuotationHtml({
    ...base,
    gstMode: 'inclusive',
    customerView: { pdfHref: '/q/x/pdf?gst=inclusive', pageUrl: 'https://x.test/q/x?gst=inclusive', imageUrl: 'https://x.test/a.png' },
  })
  assert.doesNotMatch(customer, /href="\?gst=/)
  assert.match(customer, /href="\/q\/x\/pdf\?gst=inclusive"/)
})

test('the preview is the sheet alone, with nothing in its script that needs the toolbar', () => {
  const html = renderQuotationHtml({ ...base, gstMode: 'inclusive', preview: true })
  assert.doesNotMatch(html, /class="toolbar"|print-button/)
  assert.match(html, /<div class="sheet">/)
  assert.match(html, /CGST 9%<\/td><td>INCLUSIVE/)
})

test('the chosen GST view travels in the link, and nothing else is accepted', () => {
  assert.equal(withGstView('/q/abc', 'inclusive'), '/q/abc?gst=inclusive')
  assert.equal(withGstView('/q/abc?t=1', 'extra'), '/q/abc?t=1&gst=extra')
  assert.equal(withGstView('/q/abc', null), '/q/abc')
  assert.equal(parseGstView('free'), null)
  assert.equal(parseGstView(['extra']), null)
  assert.equal(resolveGstView(null, ''), 'included')
  assert.equal(resolveGstView('x', 'extra'), 'extra')
  assert.equal(resolveGstView('inclusive', 'extra'), 'inclusive')
})

test('every earlier column is on the document', () => {
  const html = renderQuotationHtml({
    ...base,
    gstMode: 'included',
    items: [{ name: 'Sofa', sku: 'SOF-001', hsn: '9401', qty: 2, unit_price: 10000, discount_pct: 10, gst_pct: 18 }],
  })
  for (const heading of ['S NO.', 'PRODUCT', 'HSN', 'QTY', 'RATE', 'DISCOUNT', 'TAXABLE', 'GST %', 'GST AMT', 'TOTAL']) {
    assert.ok(html.includes(`>${heading}</th>`), `missing column ${heading}`)
  }
  assert.match(html, /SOF-001/)
  assert.match(html, />9401</)
  assert.match(html, />10,000</) // rate
  assert.match(html, /2,000<div class="less">\(10%\)/) // discount
  assert.match(html, />18,000</) // taxable
  assert.match(html, />18%</)
  assert.match(html, />3,240</) // GST amount
  assert.match(html, />21,240</) // line total
  assert.match(html, /Amount<\/td><td>20,000/)
  assert.match(html, /Discount<\/td><td>- 2,000/)
  assert.match(html, /Grand Total<\/td><td>21,240/)
})

test('a sale to another state shows IGST instead of CGST + SGST', () => {
  const inter = renderQuotationHtml({ ...base, gstMode: 'included', taxType: 'inter' })
  assert.match(inter, /IGST 18%<\/td><td>2,313/)
  assert.doesNotMatch(inter, /<td>CGST/)
  assert.doesNotMatch(inter, /<td>SGST/)
  assert.match(inter, /Grand Total<\/td><td>15,163/)

  const interExtra = renderQuotationHtml({ ...base, gstMode: 'extra', taxType: 'inter' })
  assert.match(interExtra, /IGST 18%<\/td><td>EXTRA/)

  const intra = renderQuotationHtml({ ...base, gstMode: 'included', taxType: 'intra' })
  assert.match(intra, /<td>CGST 9%/)
  assert.doesNotMatch(intra, /<td>IGST/)
})

test('GST supply type follows the buyer state', () => {
  const seller = '08AAACJ3998B1ZI' // Rajasthan
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerState: 'Rajasthan' }).type, 'intra')
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerState: ' gujarat ' }).type, 'inter')
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerState: 'M.P.' }).type, 'inter')
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerState: 'New Delhi' }).buyerStateCode, '07')
  // a GSTIN beats the address
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerGstin: '24ABCDE1234F1Z5', buyerState: 'Rajasthan' }).type, 'inter')
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerGstin: '08ABCDE1234F1Z5', buyerState: 'Gujarat' }).type, 'intra')
  // unknown state: assume the same state and say so
  const unknown = resolveGstSupply({ sellerGstin: seller, buyerState: '' })
  assert.equal(unknown.type, 'intra')
  assert.equal(unknown.known, false)
  assert.equal(resolveGstSupply({ sellerGstin: seller, buyerGstin: 'not-a-gstin', buyerState: 'Udaipur' }).known, false)
  assert.equal(stateCodeFromGstin('99ABCDE1234F1Z5'), null)
  assert.equal(stateCodeFromName('Tamil Nadu'), '33')
})

test('document photos use a small cached copy with the original as a fallback', () => {
  const image = documentImage('https://abc.supabase.co/storage/v1/object/public/products/a b.jpg')
  assert.equal(image?.src, '/_next/image?url=https%3A%2F%2Fabc.supabase.co%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fproducts%2Fa%20b.jpg&w=384&q=75')
  assert.equal(image?.fallback, 'https://abc.supabase.co/storage/v1/object/public/products/a b.jpg')
  assert.deepEqual(documentImage('https://example.com/x.png'), { src: 'https://example.com/x.png', fallback: null })
  assert.equal(documentImage(''), null)
  const html = renderQuotationHtml({
    ...base,
    items: [{ name: 'Chair', qty: 1, unit_price: 10, imageSrc: image?.src, imageFallbackSrc: image?.fallback }],
  })
  assert.match(html, /src="\/_next\/image\?url=[^"]+&amp;w=384&amp;q=75" data-fallback="https:\/\/abc\.supabase\.co/)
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

test('a quotation shows its own date, or the day it was made in India', () => {
  assert.equal(quotationDay({ quotation_date: '2026-12-01', created_at: '2026-12-26T10:00:00Z' }), '2026-12-01')
  assert.equal(quotationDay({ quotation_date: null, created_at: '2026-12-25T20:00:00Z' }), '2026-12-26')
  assert.equal(quotationDay({ created_at: '2026-12-25T10:00:00Z' }), '2026-12-25')
})
