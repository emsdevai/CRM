// =============================================================================
// Share links for customers.
//
// A quotation is only visible to signed-in staff. To send one to a customer
// (WhatsApp, e-mail) the app makes a link that carries a signature:
//
//     /q/<quotation id>?t=<signature>
//
// The signature is an HMAC of the id made with a secret only the server knows,
// so a link cannot be guessed or altered to open another customer's quotation.
// Nothing is stored; rotating the secret cancels every link at once.
// =============================================================================

import { createHmac, timingSafeEqual } from 'node:crypto'

export type ShareKind = 'quotation'

export function signShare(kind: ShareKind, id: string, secret: string): string {
  return createHmac('sha256', secret).update(`share:v1:${kind}:${id}`).digest('base64url')
}

export function verifyShare(kind: ShareKind, id: string, token: unknown, secret: string): boolean {
  if (typeof token !== 'string' || !token || !secret) return false
  const expected = Buffer.from(signShare(kind, id, secret))
  const given = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** Path of the customer's view of a quotation. */
export function quotationSharePath(id: string, secret: string): string {
  return `/q/${id}?t=${signShare('quotation', id, secret)}`
}

/**
 * A phone number as WhatsApp's "click to chat" wants it: digits only, with the
 * country code. Ten-digit numbers are taken to be Indian. Null when the number
 * cannot be a mobile number, in which case the user picks the chat themselves.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) return `91${digits}`
  if (digits.length >= 11 && digits.length <= 15) return digits
  return null
}
