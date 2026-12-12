import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { quotationSharePath, quotationSharePdfPath, readQuotationShare } from '@/lib/share-link'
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

  // Customers get the quotation as saved: only "print" is honoured from the link.
  const options = new URLSearchParams()
  if (url.searchParams.get('print') === '1') options.set('print', '1')

  const document = await renderQuotationDocument(service, id, options, {
    pdfHref: quotationSharePdfPath(id, secret),
    // Used by WhatsApp for the preview card it shows above the link.
    pageUrl: `${url.origin}${quotationSharePath(id, secret)}`,
    imageUrl: `${url.origin}/brand/jangid-logo.png`,
  })
  if (!document) return notFound()

  return new NextResponse(document.html, {
    status: 200,
    headers: quotationDocumentHeaders(document.nonce),
  })
}
