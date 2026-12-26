import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toCsv } from '../src/lib/export/csv'
import { DATASETS, isPhotoCell, readableText, type DatasetKey, type Sheet } from '../src/lib/export/datasets'
import { isSafePhotoPath, movePhotoLinks, safeFileName, sniffImage, uniqueNames } from '../src/lib/export/images'
import type { TableRows } from '../src/lib/export/tables'
import { openZip, ZipWriter, type Bytes } from '../src/lib/export/zip'

const line = (...cells: (string | number | boolean | null)[]) => toCsv([], [cells]).slice(1).replace(/^\r\n/, '')

test('csv: Excel mark, Windows line ends and quoting', () => {
  const csv = toCsv(['Name', 'Price ₹'], [['Sofa, "blue"', 1200.5], ['राम\nलाल', null]])
  assert.equal(csv, '\uFEFFName,Price ₹\r\n"Sofa, ""blue""",1200.5\r\n"राम\nलाल",\r\n')
})

test('csv: typed text can never run as a formula', () => {
  for (const bad of ['=1+1', '@SUM(A1)', '+1+cmd|x', '-2+3', "+91-98765-43210", '=HYPERLINK("http://x")']) {
    assert.match(line(bad), /^"?'/, bad)
  }
  assert.equal(line('\t=1+1'), "'\t=1+1\r\n")
  assert.equal(line('\r=1+1'), "\"'\r=1+1\"\r\n")
})

test('csv: real numbers and phone numbers stay usable', () => {
  assert.equal(line(-5, '-5', '-12.50', '+91 98765 43210', '+919876543210', 0, true, 'a=b'), '-5,-5,-12.50,+91 98765 43210,+919876543210,0,Yes,a=b\r\n')
  assert.equal(line(NaN, null, ''), ',,\r\n')
})

test('images: judged by their bytes; paths stay inside their folder', () => {
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0]))?.ext, 'jpg')
  assert.equal(sniffImage(new TextEncoder().encode('RIFF0000WEBPVP8 '))?.ext, 'webp')
  assert.equal(sniffImage(new TextEncoder().encode('<html><script>')), null)
  assert.equal(sniffImage(new Uint8Array()), null)
  for (const bad of ['', '../x.jpg', 'a/../../x', '/a.jpg', 'a//b', 'a\\b', './a', 'a?b', 'a%2e', 5]) assert.equal(isSafePhotoPath(bad), false, String(bad))
  assert.equal(isSafePhotoPath('products/1-ab.webp'), true)
})

test('images: names are safe on every computer and used once', () => {
  assert.equal(safeFileName('SOFA/12: "blue"'), 'SOFA-12- -blue-')
  assert.equal(safeFileName('..'), 'photo')
  const name = uniqueNames()
  assert.deepEqual([name('S1', 'jpg'), name('s1', 'jpg'), name('S1', 'png')], ['S1.jpg', 's1 (2).jpg', 'S1.png'])
})

test('images: links move to the new project only for photos that came along', () => {
  const row = { image_url: 'https://old/p/a.webp', value: { logo: ['https://old/p/b.webp'] }, other: 'https://x/a.webp' }
  assert.deepEqual(movePhotoLinks(row, 'https://old/p/', 'https://new/p/', new Set(['a.webp'])), {
    image_url: 'https://new/p/a.webp', value: { logo: ['https://old/p/b.webp'] }, other: 'https://x/a.webp',
  })
})

test('zip: comes back exactly, and damage is noticed', async () => {
  const writer = new ZipWriter()
  const photo = new Uint8Array(5000).map((_, i) => (i * 7) % 256) as Bytes
  writer.add('देना/list.txt', 'नमस्ते ₹\n'.repeat(500))
  writer.add('images/a.jpg', photo, { photo: true })
  writer.add('empty.txt', '')
  assert.throws(() => writer.add('empty.txt', 'x'), /twice/)
  const blob = writer.finish()
  const zip = await openZip(blob)
  assert.deepEqual(zip.names, ['देना/list.txt', 'images/a.jpg', 'empty.txt'])
  assert.equal(new TextDecoder().decode((await zip.read('देना/list.txt'))!), 'नमस्ते ₹\n'.repeat(500))
  assert.deepEqual(await zip.read('images/a.jpg'), photo)
  assert.equal((await zip.read('empty.txt'))!.length, 0)
  assert.equal(await zip.read('nothing'), null)

  const bytes = new Uint8Array(await blob.arrayBuffer())
  bytes[bytes.indexOf(photo[100], 300) + 0] ^= 0xff
  const broken = await openZip(new Blob([bytes]))
  await assert.rejects(async () => { for (const name of broken.names) await broken.read(name) }, /damaged/)
  await assert.rejects(openZip(new Blob([bytes.slice(0, 2000)])), /not a complete ZIP/)
})

// ── Datasets ────────────────────────────────────────────────────────────────

const tables: TableRows = {
  profiles: [{ id: 'p1', name: 'Asha', role: 'salesperson' }],
  customers: [{ id: 'c1', name: 'Ravi', phone: '+91-98765-43210', customer_number: 'JB-1', state: 'Rajasthan', created_at: '2026-01-01T00:00:00+00:00' }],
  leads: [{ id: 'l1', name: 'Lead', phone: '1', created_at: '2026-03-31T20:00:00+00:00', interested_categories: ['Sofa', 'Bed'], customer_id: null }],
  products: [{ id: 'pr1', sku: 'S-1', name: 'Sofa', category: 'Living Room', cost: 400, price: 1000, stock: 3, image_url: 'https://x/s.webp' }],
  invoices: [
    { id: 'i1', invoice_no: 'INV-1', customer_id: 'c1', invoice_date: '2026-03-31T20:00:00+00:00', payment_status: 'Paid', grand_total: 2360, salesperson_id: 'p1' },
    { id: 'i2', invoice_no: 'INV-2', customer_id: 'c1', invoice_date: '2026-04-05T06:00:00+00:00', payment_status: 'Pending', grand_total: 1180, salesperson_id: 'p1' },
  ],
  invoice_items: [
    { id: 'a', invoice_id: 'i1', product_id: 'pr1', name: 'Sofa', qty: 2, unit_price: 1000, gst_pct: 18, line_total: 2360 },
    { id: 'b', invoice_id: 'i2', product_id: 'pr1', name: 'Sofa', qty: 1, unit_price: 1000, gst_pct: 18, line_total: 1180 },
  ],
  orders: [{ id: 'o1', order_no: 7, order_date: '2026-04-02', customer_name: 'Ravi', photos: ['orders/a.jpg', 'orders/b.jpg'], stage: 'Order Placed' }],
  order_items: [{ id: 'oi1', order_id: 'o1', name: 'Bed', qty: 2, sort_order: 0 }],
  order_money: [{ order_id: 'o1', total: 5000, rates: { oi1: 2500 } }],
  order_payments: [{ id: 'op1', order_id: 'o1', amount: 1500.5, paid_on: '2026-04-03' }],
}

const cell = (sheet: Sheet, row: number, heading: string) => sheet.rows[row][sheet.headings.indexOf(heading)]

test('every export builds its announced sheets, also when nothing is there', () => {
  for (const key of Object.keys(DATASETS) as DatasetKey[]) {
    for (const input of [{}, tables]) {
      const sheets = DATASETS[key].build(input, {})
      assert.deepEqual(sheets.map((sheet) => sheet.name), DATASETS[key].sheets.map((sheet) => sheet.name), key)
      for (const sheet of sheets) for (const row of sheet.rows) assert.equal(row.length, sheet.headings.length, sheet.name)
    }
  }
})

test('dates are India dates, for the range as well', () => {
  const [sheet] = DATASETS.leads.build(tables, { from: '2026-04-01', to: '2026-04-01' })
  assert.equal(sheet.rows.length, 1)
  assert.equal(cell(sheet, 0, 'Added on'), '2026-04-01')
  assert.equal(DATASETS.leads.build(tables, { to: '2026-03-31' })[0].rows.length, 0)
})

test('customers: a phone number with dashes stays a phone number', () => {
  assert.equal(cell(DATASETS.customers.build(tables, {})[0], 0, 'Phone'), '+91 98765 43210')
})

test('orders: amounts, balance and private photos', () => {
  const [orders, items] = DATASETS.orders.build(tables, {})
  assert.equal(cell(orders, 0, 'Balance'), 3499.5)
  assert.equal(cell(items, 0, 'Amount'), 5000)
  const photos = cell(orders, 0, 'Photos')
  assert.ok(isPhotoCell(photos))
  assert.deepEqual(photos.photos.map((photo) => [photo.source, photo.bucket, photo.name]), [['orders/a.jpg', 'order-photos', 'Order 7'], ['orders/b.jpg', 'order-photos', 'Order 7']])
})

test('sales figures match the Analytics page', () => {
  const input = { ...tables, monthly_cogs_overrides: [{ month: '2026-04', cogs_override: 100 }] }
  const [months, categories, sellers] = DATASETS.analytics.build(input, {})
  // The first invoice was made after midnight India time, so it belongs to April.
  assert.equal(months.rows.length, 1)
  assert.deepEqual(months.rows[0], ['2026-04', 2, 3540, 540, 1, 2360, 100, true, 2260, 95.8])
  assert.deepEqual(categories.rows[0], ['Living Room', 2, 2360, 2000, 360, 800, 1200, 60])
  assert.deepEqual(sellers.rows[0], ['Asha', 2, 3540, 540, 1, 2360, 800, 1560, 66.1])
  // A cost typed for the whole month does not fit part of it.
  assert.equal(DATASETS.analytics.build(input, { from: '2026-04-01', to: '2026-04-10' })[0].rows[0][6], 800)
})

test('the readable file lists every record', () => {
  const text = readableText('Title', ['Info'], [{ label: 'Things', headings: ['Name', 'Empty', 'Ok'], rows: [['Sofa', null, true]] }])
  assert.match(text, /Things \(1\)\r\n-+\r\nName: Sofa\r\nOk: Yes\r\n/)
  assert.doesNotMatch(text, /Empty/)
})
