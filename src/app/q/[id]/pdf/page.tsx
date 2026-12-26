import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { quotationSharePath, readQuotationShare } from '@/lib/share-link'
import { parseGstView, withGstView } from '@/lib/gst-view'
import { shareSecret } from '@/lib/server/share-secret'
import { CustomerPdf } from '@/components/quotations/customer-pdf'

// "Download PDF" on the customer's view of a quotation (/q/<code>). No sign-in:
// the code in the address is the permission. The PDF is made in the customer's
// own browser from that same view.

export const metadata: Metadata = {
  title: 'Your quotation (PDF) — Jangid Brothers',
  robots: { index: false, follow: false },
}

export default async function CustomerQuotationPdfPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ t?: string | string[]; gst?: string | string[] }>
}) {
  const [{ id: segment }, { t, gst }] = await Promise.all([params, searchParams])
  const secret = shareSecret()
  const id = readQuotationShare(segment, typeof t === 'string' ? t : null, secret)
  if (!id) notFound()

  return <CustomerPdf documentPath={withGstView(quotationSharePath(id, secret), parseGstView(gst))} />
}
