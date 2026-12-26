import { NextRequest, NextResponse } from 'next/server'
import { getSessionContext } from '@/lib/server/context'
import { parseGstView, withGstView } from '@/lib/gst-view'
import { readSendTarget, sendPath } from '@/lib/server/document-send'
import { DEFAULT_QUOTATION_COMPANY } from '@/lib/documents/quotation-html'
import { documentLinkMessage, whatsappChatUrl } from '@/lib/whatsapp'

// /send/quotation/<id> and /send/invoice/<id>
//
// For signed-in staff: opens the customer's WhatsApp chat with the message and
// the customer's link already typed, exactly as the "Send on WhatsApp" button
// on the document's page does. The assistant replies with this link, because a
// short path is something it can write reliably and a long wa.me address is not.
//
// Nothing is sent from here: WhatsApp opens and the person presses send.

export const dynamic = 'force-dynamic'

const plain = (text: string, status: number) =>
  new NextResponse(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ kind: string; id: string }> },
) {
  const { kind, id } = await params
  if (kind !== 'quotation' && kind !== 'invoice') return plain('Not found.', 404)

  // How GST is written on the quotation, when a way was chosen.
  const gstView = kind === 'quotation' ? parseGstView(new URL(request.url).searchParams.get('gst')) : null

  const ctx = await getSessionContext()
  if (!ctx) {
    const login = new URL('/login', request.url)
    login.searchParams.set('redirectTo', sendPath(kind, id, gstView))
    return NextResponse.redirect(login)
  }

  const target = await readSendTarget(ctx.supabase, kind, id)
  if (!target) return plain(`This ${kind} was not found.`, 404)
  if (!target.sharePath) return plain('Customer links are switched off on this server, so there is nothing to send.', 503)

  const text = documentLinkMessage({
    kind,
    customerName: target.customerName,
    number: target.number,
    companyName: DEFAULT_QUOTATION_COMPANY.name,
    link: `${new URL(request.url).origin}${withGstView(target.sharePath, gstView)}`,
  })

  // With no usable number on record, WhatsApp asks which chat to send it to.
  const response = NextResponse.redirect(whatsappChatUrl(target.whatsappTo, text), 302)
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}
