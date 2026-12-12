import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pdfFileName, planPageBreaks } from '../src/lib/pdf-pages'

test('a document that fits on one page is not cut', () => {
  assert.deepEqual(planPageBreaks(1000, 1123, 1096, []), [0, 1000])
  // a hair over a page (rounding) still counts as one page
  assert.deepEqual(planPageBreaks(1124, 1123, 1096, []), [0, 1124])
})

test('a long document is cut at the page height when nothing is in the way', () => {
  assert.deepEqual(planPageBreaks(2500, 1000, 900, []), [0, 1000, 1900, 2500])
})

test('a cut never goes through a row: it moves up to the top of that row', () => {
  const rows = [
    { top: 900, bottom: 1050 }, // straddles the first limit (1000)
    { top: 1050, bottom: 1200 },
  ]
  assert.deepEqual(planPageBreaks(1500, 1000, 900, rows), [0, 900, 1500])
})

test('with nested blocks the outermost one that straddles the cut wins', () => {
  const blocks = [
    { top: 800, bottom: 1300 }, // the footer block
    { top: 950, bottom: 1020 }, // a line inside it
  ]
  assert.deepEqual(planPageBreaks(1400, 1000, 900, blocks), [0, 800, 1400])
})

test('a block taller than a page is cut rather than leaving a page empty', () => {
  assert.deepEqual(planPageBreaks(2600, 1000, 900, [{ top: 100, bottom: 2500 }]), [0, 1000, 1900, 2600])
})

test('nonsense sizes do not loop forever', () => {
  assert.deepEqual(planPageBreaks(0, 1000, 900, []), [0, 0])
  assert.deepEqual(planPageBreaks(500, 0, 0, []), [0, 500])
})

test('PDF file names are plain and safe', () => {
  assert.equal(pdfFileName('Quotation', '57/26-27', 'Cadila Pharma (Udaipur)'), 'Quotation-57-26-27-Cadila-Pharma-Udaipur.pdf')
  assert.equal(pdfFileName('Quotation', 'D01D47C2', null), 'Quotation-D01D47C2.pdf')
  assert.equal(pdfFileName('Quotation', '3/26-27', '../../etc/passwd'), 'Quotation-3-26-27-etc-passwd.pdf')
  assert.equal(pdfFileName('Quotation', '3/26-27', 'राम फर्नीचर'), 'Quotation-3-26-27.pdf')
})
