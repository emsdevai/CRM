// =============================================================================
// WhatsApp "click to chat": opening a customer's chat with the message already
// typed. No imports, so it can be used in the browser and on the server.
//
// What WhatsApp allows from a web page: choosing the number and the text.
// What it does not allow: attaching a file, or hiding a link behind words
// ("click here") — a link in a chat is always shown as its address, with a
// preview card above it when the page describes itself (see quotation-html).
// =============================================================================

/**
 * A phone number as WhatsApp wants it: digits only, with the country code.
 * Ten-digit numbers are taken to be Indian. Null when the number cannot be a
 * mobile number, in which case the user picks the chat themselves.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) return `91${digits}`
  if (digits.length >= 11 && digits.length <= 15) return digits
  return null
}

/** "919410011223" → "+91 94100 11223"; other countries → "+<digits>". */
export function displayWhatsappNumber(number: string | null | undefined): string {
  const digits = (number ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
  }
  return `+${digits}`
}

/** Opens the chat with `number` (or WhatsApp's own chat picker when null) with `text` typed in. */
export function whatsappChatUrl(number: string | null | undefined, text: string): string {
  const to = (number ?? '').replace(/\D/g, '')
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
}

/** What is being sent; the word is used in the message as it is. */
export type SharedDocumentKind = 'quotation' | 'invoice'

export interface DocumentMessage {
  kind: SharedDocumentKind
  customerName?: string | null
  /** The quotation or invoice number as printed on it. */
  number: string
  companyName: string
}

const greeting = (name?: string | null) => (name?.trim() ? `Dear ${name.trim()},` : 'Hello,')

/** The message that carries the customer's link. *…* is bold in WhatsApp. */
export function documentLinkMessage(message: DocumentMessage & { link: string }): string {
  return [
    greeting(message.customerName),
    '',
    `Your ${message.kind} *${message.number}* from *${message.companyName}* is ready.`,
    '',
    `*Click here to view your ${message.kind}:*`,
    message.link,
    '',
    'Thank you.',
  ].join('\n')
}

/**
 * The message that goes with the PDF file. It does not say "attached": where
 * the file has to be added by hand, a message claiming so could be sent alone.
 */
export function documentFileMessage(message: DocumentMessage): string {
  return [
    greeting(message.customerName),
    '',
    // "Pvt. Ltd." already ends in a full stop: keep one, outside the bold.
    `Please find your ${message.kind} *${message.number}* from *${message.companyName.replace(/\.$/, '')}*.`,
    '',
    'Thank you.',
  ].join('\n')
}

/** iPhone / iPad (an iPad may call itself a Mac, but a Mac has no touch screen). */
export function isAppleTouchDevice(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
}

/**
 * What to hand to the phone's share sheet so that the PDF itself arrives.
 * On iPhone, WhatsApp takes the text and drops the file when both are given,
 * so only the file is shared there; on Android the text becomes the caption.
 */
export function pdfShareData<T>(file: T, text: string, appleTouchDevice: boolean): { files: T[]; text?: string } {
  return appleTouchDevice ? { files: [file] } : { files: [file], text }
}
