import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  quotationSharePath,
  quotationSharePdfPath,
  readQuotationShare,
  readShareCode,
  shareCode,
  signShare,
  verifyShare,
  whatsappNumber,
} from '../src/lib/share-link'
import {
  displayWhatsappNumber,
  quotationFileMessage,
  quotationLinkMessage,
  whatsappChatUrl,
} from '../src/lib/whatsapp'

const ID = '0b9f3c1e-5a50-4f0e-9d59-6a0f6f5d01d4'
const OTHER = '7e1c2a44-91b7-4a3e-8a63-1d2f0f9a77aa'
const SECRET = 'test-secret'

test('a share link opens only the quotation it was made for', () => {
  const token = signShare('quotation', ID, SECRET)
  assert.equal(verifyShare('quotation', ID, token, SECRET), true)
  assert.equal(verifyShare('quotation', OTHER, token, SECRET), false)
})

test('a share link made with another secret, altered, or missing is refused', () => {
  const token = signShare('quotation', ID, SECRET)
  assert.equal(verifyShare('quotation', ID, token, 'another-secret'), false)
  assert.equal(verifyShare('quotation', ID, `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`, SECRET), false)
  assert.equal(verifyShare('quotation', ID, token.slice(0, 10), SECRET), false)
  assert.equal(verifyShare('quotation', ID, '', SECRET), false)
  assert.equal(verifyShare('quotation', ID, null, SECRET), false)
  assert.equal(verifyShare('quotation', ID, token, ''), false)
})

test('the share path is one short URL-safe word, with no query string', () => {
  const path = quotationSharePath(ID, SECRET)
  assert.match(path, /^\/q\/[A-Za-z0-9_-]{34}$/)
  assert.equal(quotationSharePdfPath(ID, SECRET), `${path}/pdf`)
})

test('a short code gives back the id it was made for, and only when genuine', () => {
  const code = shareCode('quotation', ID, SECRET)
  assert.equal(readShareCode('quotation', code, SECRET), ID)
  assert.equal(readShareCode('quotation', shareCode('quotation', ID.toUpperCase(), SECRET), SECRET), ID)
  // made with another secret, for another quotation, altered, cut short, or not a code at all
  assert.equal(readShareCode('quotation', code, 'another-secret'), null)
  assert.notEqual(shareCode('quotation', OTHER, SECRET).slice(22), code.slice(22))
  assert.equal(readShareCode('quotation', shareCode('quotation', OTHER, SECRET).slice(0, 22) + code.slice(22), SECRET), null)
  assert.equal(readShareCode('quotation', `${code.slice(0, -1)}${code.endsWith('A') ? 'B' : 'A'}`, SECRET), null)
  assert.equal(readShareCode('quotation', code.slice(0, 33), SECRET), null)
  assert.equal(readShareCode('quotation', `${code}A`, SECRET), null)
  assert.equal(readShareCode('quotation', '../../etc/passwd', SECRET), null)
  assert.equal(readShareCode('quotation', null, SECRET), null)
  assert.equal(readShareCode('quotation', code, ''), null)
  assert.equal(shareCode('quotation', 'not-a-uuid', SECRET), '')
})

test('customer links: the short form and the older ?t= form both open, nothing else does', () => {
  const code = shareCode('quotation', ID, SECRET)
  assert.equal(readQuotationShare(code, null, SECRET), ID)
  assert.equal(readQuotationShare(ID, signShare('quotation', ID, SECRET), SECRET), ID)
  assert.equal(readQuotationShare(ID, null, SECRET), null)
  assert.equal(readQuotationShare(ID, code, SECRET), null)
  assert.equal(readQuotationShare(OTHER, signShare('quotation', ID, SECRET), SECRET), null)
  assert.equal(readQuotationShare(code, null, ''), null)
})

test('WhatsApp chat link: the customer number and the whole message are filled in', () => {
  const text = quotationLinkMessage({
    customerName: 'Vikram Sharma',
    quoteNo: '1/26-27',
    companyName: 'Jangid Brothers Pvt. Ltd.',
    link: 'https://example.test/q/abc',
  })
  assert.match(text, /^Dear Vikram Sharma,\n/)
  assert.match(text, /\*Click here to view your quotation:\*\nhttps:\/\/example\.test\/q\/abc\n/)
  const url = new URL(whatsappChatUrl('919410011223', text))
  assert.equal(url.origin + url.pathname, 'https://wa.me/919410011223')
  assert.equal(url.searchParams.get('text'), text)
  // no number on record: WhatsApp's own chat picker
  assert.equal(new URL(whatsappChatUrl(null, 'hi')).pathname, '/')
  assert.match(quotationLinkMessage({ quoteNo: '1', companyName: 'JB', link: 'x' }), /^Hello,\n/)
  assert.doesNotMatch(quotationFileMessage({ customerName: 'A', quoteNo: '1', companyName: 'JB' }), /http/)
})

test('WhatsApp numbers are shown the way people read them', () => {
  assert.equal(displayWhatsappNumber('919410011223'), '+91 94100 11223')
  assert.equal(displayWhatsappNumber('971501234567'), '+971501234567')
  assert.equal(displayWhatsappNumber(null), '')
  assert.equal(whatsappNumber(displayWhatsappNumber('919410011223')), '919410011223')
})

test('WhatsApp numbers: Indian mobiles get the country code, junk is refused', () => {
  assert.equal(whatsappNumber('97856 40409'), '919785640409')
  assert.equal(whatsappNumber('09785640409'), '919785640409')
  assert.equal(whatsappNumber('+91 97856-40409'), '919785640409')
  assert.equal(whatsappNumber('0091 9785640409'), '919785640409')
  assert.equal(whatsappNumber('+971 50 123 4567'), '971501234567')
  assert.equal(whatsappNumber('2412345'), null)
  assert.equal(whatsappNumber(''), null)
  assert.equal(whatsappNumber(null), null)
})
