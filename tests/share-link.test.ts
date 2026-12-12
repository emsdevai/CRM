import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  quotationSharePath,
  signShare,
  verifyShare,
  whatsappNumber,
} from '../src/lib/share-link'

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

test('the share path carries the id and a URL-safe signature', () => {
  const path = quotationSharePath(ID, SECRET)
  assert.match(path, new RegExp(`^/q/${ID}\\?t=[A-Za-z0-9_-]{43}$`))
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
