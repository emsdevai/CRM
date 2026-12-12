// =============================================================================
// Share links for customers.
//
// Quotations and invoices are only visible to signed-in staff. To send one to a
// customer (WhatsApp, e-mail) the app makes a short link that carries a signature:
//
//     /q/<34 characters>   a quotation
//     /i/<34 characters>   an invoice
//
// The first 22 characters are the document's id, the last 12 are an HMAC of it
// (and of its kind) made with a secret only the server knows, so a link cannot
// be guessed, altered to open another customer's document, or reused for the
// other kind. Nothing is stored; rotating the secret cancels every link at once.
//
// Links sent before the short form existed look like /q/<id>?t=<signature>
// and keep working.
// =============================================================================

import { createHmac, timingSafeEqual } from 'node:crypto'

export type ShareKind = 'quotation' | 'invoice'

export function signShare(kind: ShareKind, id: string, secret: string): string {
  return createHmac('sha256', secret).update(`share:v1:${kind}:${id}`).digest('base64url')
}

export function verifyShare(kind: ShareKind, id: string, token: unknown, secret: string): boolean {
  if (typeof token !== 'string' || !token || !secret) return false
  const expected = Buffer.from(signShare(kind, id, secret))
  const given = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CODE = /^[A-Za-z0-9_-]{34}$/
const SIGNATURE_BYTES = 9 // 72 bits, 12 characters

/** The short form: id and signature in one URL-safe word. Empty when `id` is not a UUID. */
export function shareCode(kind: ShareKind, id: string, secret: string): string {
  if (!UUID.test(id) || !secret) return ''
  const canonical = id.toLowerCase()
  const signature = createHmac('sha256', secret)
    .update(`share:v2:${kind}:${canonical}`)
    .digest()
    .subarray(0, SIGNATURE_BYTES)
  return Buffer.from(canonical.replace(/-/g, ''), 'hex').toString('base64url') + signature.toString('base64url')
}

/** The id a short code was made for, or null when the code is not genuine. */
export function readShareCode(kind: ShareKind, code: unknown, secret: string): string | null {
  if (typeof code !== 'string' || !CODE.test(code) || !secret) return null
  const hex = Buffer.from(code.slice(0, 22), 'base64url').toString('hex')
  if (hex.length !== 32) return null
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  const expected = Buffer.from(shareCode(kind, id, secret))
  const given = Buffer.from(code)
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null
}

/**
 * The id a customer link points at, whichever form the link has: the short
 * code, or the older id with its "?t=" signature. Null when it is not genuine.
 */
export function readQuotationShare(segment: string, token: unknown, secret: string): string | null {
  if (!secret) return null
  if (UUID.test(segment)) return verifyShare('quotation', segment, token, secret) ? segment : null
  return readShareCode('quotation', segment, secret)
}

/** Path of the customer's view of a quotation. */
export function quotationSharePath(id: string, secret: string): string {
  return `/q/${shareCode('quotation', id, secret)}`
}

/** Path of the page that hands the customer the quotation as a PDF file. */
export function quotationSharePdfPath(id: string, secret: string): string {
  return `${quotationSharePath(id, secret)}/pdf`
}

/** Path of the customer's view of an invoice. */
export function invoiceSharePath(id: string, secret: string): string {
  return `/i/${shareCode('invoice', id, secret)}`
}

/** Path of the page that hands the customer the invoice as a PDF file. */
export function invoiceSharePdfPath(id: string, secret: string): string {
  return `${invoiceSharePath(id, secret)}/pdf`
}

// Kept here for existing imports; the WhatsApp helpers live in lib/whatsapp.
export { whatsappNumber } from './whatsapp'

