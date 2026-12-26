import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { quotationSharePath, quotationSharePdfPath, readQuotationShare } from '@/lib/share-link'
import { parseGstView, withGstView } from '@/lib/gst-view'
import { shareSecret } from '@/lib/server/share-secret'
import { quotationDocumentHeaders, renderQuotationDocument } from '@/lib/server/quotation-document'

// The customer's view of a quotation, opened from a link sent on WhatsApp.
// No sign-in: the link's signature is the permission, and it opens this one
// quotation only (see lib/share-link).

const notFound = () =>
  new NextResponse('This link is not valid. Please ask Jangid Brothers for a new one.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' },
  })

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: segment } = await params
  const url = new URL(request.url)

  const secret = shareSecret()
  const id = readQuotationShare(segment, url.searchParams.get('t'), secret)
  if (!id) return notFound()

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!supabaseUrl || !serviceKey) return notFound()

  // The signature has been checked, so read with the server's own access.
  const service = createServerClient(supabaseUrl, serviceKey, {
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // Customers get the quotation as saved. The link only carries how GST is written
  // on it (chosen when it was sent; the figures behind it are the same) and "print".
  const options = new URLSearchParams()
  const gstView = parseGstView(url.searchParams.get('gst'))
  if (gstView) options.set('gst', gstView)
  if (url.searchParams.get('print') === '1') options.set('print', '1')

  const document = await renderQuotationDocument(service, id, options, {
    pdfHref: withGstView(quotationSharePdfPath(id, secret), gstView),
    // Used by WhatsApp for the preview card it shows above the link.
    pageUrl: `${url.origin}${withGstView(quotationSharePath(id, secret), gstView)}`,
    imageUrl: `${url.origin}/brand/jangid-logo.png`,
  })
  if (!document) return notFound()

  return new NextResponse(document.html, {
    status: 200,
    headers: quotationDocumentHeaders(document.nonce),
  })
}
