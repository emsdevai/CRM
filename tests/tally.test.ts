import assert from 'node:assert/strict'
import { test } from 'node:test'
import { doesNotAddUp, invoiceFigures } from '../src/lib/export/sales'
import type { Row, TableRows } from '../src/lib/export/tables'
import { buildTally, gstRegister, stateName, voucherEntries, xmlText } from '../src/lib/export/tally'

const customer = (id: string, name: string, more: Row = {}): Row => ({ id, name, customer_number: `JB-${id}`, created_at: `2026-01-0${id.slice(-1)}T00:00:00Z`, ...more })
const invoice = (id: string, more: Row = {}): Row => ({ id: `inv-${id}`, invoice_no: `INV/${id}`, invoice_date: '2026-11-10T06:00:00+00:00', ...more })
const item = (invoiceId: string, qty: number, unit_price: number, more: Row = {}): Row => ({ invoice_id: `inv-${invoiceId}`, name: 'Sofa', qty, unit_price, gst_pct: 18, ...more })

/** A small strict parser: throws on anything that is not well-formed. */
function parseXml(xml: string): { name: string; text: string }[] {
  const stack: string[] = []
  const leaves: { name: string; text: string }[] = []
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '')
  let last = 0
  for (const match of body.matchAll(/<(\/?)([A-Z][A-Z0-9.]*)((?:\s+[\w:]+="[^"<]*")*)\s*>/g)) {
    const text = body.slice(last, match.index)
    assert.doesNotMatch(text.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, ''), /[<>&]/, 'unescaped text')
    if (match[1]) {
      assert.equal(stack.pop(), match[2])
      leaves.push({ name: match[2], text })
    } else stack.push(match[2])
    last = match.index! + match[0].length
  }
  assert.deepEqual(stack, [])
  return leaves
}

const vouchers = (xml: string) => xml.split('<VOUCHER ').slice(1)
const values = (xml: string, name: string) => parseXml(xml).filter((leaf) => leaf.name === name).map((leaf) => leaf.text)

const tables: TableRows = {
  customers: [
    customer('1', 'Ravi & Sons <Udaipur>', { state: 'Rajasthan', gst_number: '08ABCDE1234F1Z5', address: 'Line 1\nLine 2' }),
    customer('2', 'Meera', { state: 'Gujarat' }),
    customer('3', 'meera ', { state: 'Rajasthan' }),
    customer('4', 'Cash'),
  ],
  invoices: [
    invoice('1', { customer_id: '1', grand_total: 3835.07, extra_charges: 100, extra_charges_gst_pct: 18, freight_charges: 250 }),
    invoice('2', { customer_id: '2', grand_total: 1180 }),
    invoice('3', { customer_id: '3', grand_total: 1180, card_surcharge_pct: 2 }),
    invoice('4', { customer_id: '4', grand_total: 118, tax_type: 'inter' }),
    invoice('5', { customer_id: '4', grand_total: 0 }),
    invoice('6', { customer_id: '2', grand_total: 99, invoice_date: '2026-12-01T00:00:00+00:00' }),
  ],
  invoice_items: [
    item('1', 3, 999.99, { discount_pct: 1.5, name: 'Sofa \u0001"L" राम' }), item('1', 1, 33.33, { gst_pct: 5 }),
    item('2', 1, 1000), item('3', 1, 1000), item('4', 1, 100), item('6', 1, 99, { gst_pct: 0 }),
  ],
}
const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' }

test('every voucher adds up to zero to the paisa, with the customer as debit', () => {
  const { vouchersXml, invoices } = buildTally(tables, NOVEMBER)
  assert.equal(invoices, 4)
  parseXml(vouchersXml)
  const list = vouchers(vouchersXml)
  assert.equal(list.length, 4)
  for (const voucher of list) {
    const amounts = [...voucher.matchAll(/<ISDEEMEDPOSITIVE>(Yes|No)<\/ISDEEMEDPOSITIVE>(?:<ISPARTYLEDGER>Yes<\/ISPARTYLEDGER>)?<AMOUNT>(-?\d+\.\d\d)<\/AMOUNT>/g)]
    assert.ok(amounts.length >= 2)
    assert.equal(amounts.reduce((sum, [, , amount]) => sum + Math.round(Number(amount) * 100), 0), 0)
    for (const [, positive, amount] of amounts) assert.equal(positive, Number(amount) < 0 ? 'Yes' : 'No')
    assert.match(voucher, /<ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes/)
    assert.match(voucher, /<DATE>20261110<\/DATE>/)
  }
})

test('many awkward amounts all balance', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let n = 0; n < 500; n++) {
    const t: TableRows = {
      invoices: [invoice('1', { grand_total: n % 3 ? Math.round(random() * 1e7) / 100 + 1 : null, freight_charges: random() * 99, extra_charges: random() * 500, extra_charges_gst_pct: 12, card_surcharge_pct: n % 2, tax_type: n % 5 ? 'intra' : 'inter' })],
      invoice_items: [item('1', 1 + (n % 4), random() * 9999, { discount_pct: random() * 30 }), item('1', 1, random() * 50, { gst_pct: 5 })],
    }
    const [f] = invoiceFigures(t)
    const entries = voucherEntries(f, 'P')
    assert.equal(entries.reduce((sum, entry) => sum + entry.amount, 0), 0)
    assert.ok(entries.every((entry) => Number.isInteger(entry.amount)))
    assert.equal(f.cgst, f.sgst)
    if (f.invoice.grand_total === null) assert.equal(f.roundOff, 0)
  }
})

test('CGST + SGST or IGST is decided as on the invoice', () => {
  const [one, two, three, four] = invoiceFigures(tables, NOVEMBER)
  assert.deepEqual([one.igst, one.cgst === one.sgst && one.cgst > 0], [0, true])
  assert.deepEqual([two.igst, two.cgst], [18000, 0])
  // card charge: 2% of 1180 = 23.60, with 18% GST; 184.25 cannot be halved, so both halves are 92.13
  assert.deepEqual([three.cardCharge, three.cgst + three.sgst, three.roundOff], [2360, 18426, -2786])
  assert.equal(doesNotAddUp(three), true)
  assert.deepEqual([four.igst, four.cgst], [1800, 0])
})

test('two people with the same name get two ledgers, in every period the same', () => {
  const names = (range: typeof NOVEMBER) => values(buildTally(tables, range).vouchersXml, 'PARTYLEDGERNAME')
  assert.deepEqual(names(NOVEMBER), ['Ravi &amp; Sons &lt;Udaipur&gt;', 'Meera', 'meera (JB-3)', 'Cash (JB-4)'])
  assert.deepEqual(names({ from: '2026-12-01', to: '2026-12-31' }), ['Meera'])
})

test('a lead who became a customer keeps one ledger', () => {
  const t: TableRows = {
    customers: [customer('1', 'Ravi')],
    leads: [{ id: 'l1', name: 'Ravi', customer_id: '1' }, { id: 'l2', name: 'Ravi', customer_id: null }],
    invoices: [invoice('1', { customer_id: '1', grand_total: 118 }), invoice('2', { lead_id: 'l1', grand_total: 118 }), invoice('3', { lead_id: 'l2', grand_total: 118 })],
    invoice_items: [item('1', 1, 100), item('2', 1, 100), item('3', 1, 100)],
  }
  assert.deepEqual(values(buildTally(t, {}).vouchersXml, 'PARTYLEDGERNAME'), ['Ravi', 'Ravi', 'Ravi (Lead l2)'])
})

test('every ledger a voucher uses is in the ledger file', () => {
  const { ledgersXml, vouchersXml } = buildTally(tables, NOVEMBER)
  const known = new Set(values(ledgersXml, 'NAME'))
  for (const name of values(vouchersXml, 'LEDGERNAME')) assert.ok(known.has(name), name)
  assert.match(ledgersXml, /<PARTYGSTIN>08ABCDE1234F1Z5<\/PARTYGSTIN>/)
  assert.match(ledgersXml, /<LEDSTATENAME>Gujarat<\/LEDSTATENAME>/)
  assert.match(ledgersXml, /<REPORTNAME>All Masters<\/REPORTNAME>/)
})

test('the XML has no forbidden characters and is plain ASCII', () => {
  const { ledgersXml, vouchersXml } = buildTally(tables, NOVEMBER)
  for (const xml of [ledgersXml, vouchersXml]) assert.match(xml, /^[\n\x20-\x7e]*$/)
  assert.equal(xmlText('a\u0000\u0001\uFFFE\uD800<&>"\'₹😀'), 'a&lt;&amp;&gt;&quot;&apos;&#8377;&#128512;')
})

test('odd invoices are pointed out', () => {
  const { checks } = buildTally(tables, NOVEMBER)
  assert.ok(checks.some((check) => check.startsWith('INV/5: left out')))
  assert.ok(checks.some((check) => check.startsWith('INV/3: the total on the invoice is Rs 1180.00')))
  assert.ok(!checks.some((check) => check.startsWith('INV/2')))
})

test('state names', () => {
  assert.equal(stateName('08ABCDE1234F1Z5', 'Gujarat'), 'Rajasthan')
  assert.equal(stateName('', 'tamil nadu'), 'Tamil Nadu')
  assert.equal(stateName('', 'nowhere'), '')
})

test('the GST register adds up', () => {
  const [register, byRate] = gstRegister(tables, NOVEMBER)
  for (const row of register.rows) {
    const total = (row.slice(6, 12) as number[]).reduce((sum, value) => sum + Math.round(value * 100), 0)
    assert.equal(total, Math.round((row[12] as number) * 100))
  }
  assert.deepEqual(byRate.rows.filter((row) => row[0] === 'INV/1').map((row) => row[5]), [5, 18])
})
