import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { invoiceSharePath, readShareCode } from '@/lib/share-link'
import { shareSecret } from '@/lib/server/share-secret'
import { CustomerPdf } from '@/components/quotations/customer-pdf'

// "Download PDF" on the customer's view of an invoice (/i/<code>). No sign-in:
// the code in the address is the permission. The PDF is made in the customer's
// own browser from that same view.

export const metadata: Metadata = {
  title: 'Your invoice (PDF) — Jangid Brothers',
  robots: { index: false, follow: false },
}

export default async function CustomerInvoicePdfPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: code } = await params
  const secret = shareSecret()
  const id = readShareCode('invoice', code, secret)
  if (!id) notFound()

  return <CustomerPdf kind="invoice" documentPath={invoiceSharePath(id, secret)} />
}
