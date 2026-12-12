import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { invoiceSharePath, invoiceSharePdfPath, readShareCode } from '@/lib/share-link'
import { shareSecret } from '@/lib/server/share-secret'
import { invoiceDocumentHeaders, renderInvoiceDocument } from '@/lib/server/invoice-document'

// The customer's view of an invoice, opened from a link sent on WhatsApp.
// No sign-in: the link's signature is the permission, and it opens this one
// invoice only (see lib/share-link). The view has no payment controls.

const notFound = () =>
  new NextResponse('This link is not valid. Please ask Jangid Brothers for a new one.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: code } = await params
  const url = new URL(request.url)

  const secret = shareSecret()
  const id = readShareCode('invoice', code, secret)
  if (!id) return notFound()

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!supabaseUrl || !serviceKey) return notFound()

  // The signature has been checked, so read with the server's own access.
  const service = createServerClient(supabaseUrl, serviceKey, {
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const document = await renderInvoiceDocument(service, id, {
    pdfHref: invoiceSharePdfPath(id, secret),
    // Used by WhatsApp for the preview card it shows above the link.
    pageUrl: `${url.origin}${invoiceSharePath(id, secret)}`,
    imageUrl: `${url.origin}/brand/jangid-logo.png`,
  })
  if (!document) return notFound()

  return new NextResponse(document.html, {
    status: 200,
    headers: invoiceDocumentHeaders(document.nonce, true),
  })
}
