import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/server/context'
import { invoiceDocumentHeaders, renderInvoiceDocument } from '@/lib/server/invoice-document'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const supabase = await createClient()

  const {
    data: { user },
  } = await getRequestUser()
  if (!user) return new NextResponse('Unauthorized', { status: 401 })

  // Row Level Security decides whether this user may see the invoice.
  const document = await renderInvoiceDocument(supabase, id)
  if (!document) return new NextResponse('Invoice not found', { status: 404 })

  return new NextResponse(document.html, {
    status: 200,
    headers: invoiceDocumentHeaders(document.nonce, false),
  })
}
