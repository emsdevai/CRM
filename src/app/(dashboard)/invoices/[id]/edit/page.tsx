import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getInvoiceById } from '@/lib/actions/invoices'
import { PageHeader } from '@/components/shared/page-header'
import { InvoiceEditForm } from '@/components/invoices/invoice-edit-form'
import type { InvoiceItem } from '@/lib/types/database'
import { getCurrentUserProfile, getRequestUser } from '@/lib/server/context'
import { getDocumentDefaults } from '@/lib/server/company'

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function InvoiceEditPage({ params }: PageProps) {
  const { id } = await params

  const supabase = await createClient()
  const { data: { user } } = await getRequestUser()
  if (!user) redirect('/login')

  const { profile: profile } = await getCurrentUserProfile()

  // All roles can edit invoices (admin can delete/void; others can update freight, payment, items)
  if (!user) redirect('/login')

  const [{ data: invoice, error }, defaults] = await Promise.all([getInvoiceById(id), getDocumentDefaults()])
  if (error || !invoice) notFound()

  const customer = invoice.customer as { id: string; name: string } | null

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <PageHeader
        title={`Edit Invoice ${invoice.invoice_no}`}
        breadcrumb={[
          { label: 'Invoices', href: '/invoices' },
          { label: invoice.invoice_no, href: `/invoices/${id}` },
          { label: 'Edit' },
        ]}
      />

      <InvoiceEditForm
        invoiceId={id}
        invoiceNo={invoice.invoice_no}
        initialDate={invoice.invoice_date}
        initialCustomerId={customer?.id ?? null}
        initialCustomerName={customer?.name ?? null}
        initialFreightCharges={(invoice as any).freight_charges ?? 0}
        initialPaymentMethod={(invoice as any).payment_method ?? null}
        initialPaymentCardType={(invoice as any).payment_card_type ?? null}
        initialCardSurchargePct={(invoice as any).card_surcharge_pct ?? 0}
        initialPaymentReference={(invoice as any).payment_reference ?? null}
        initialPaymentMeta={(invoice as any).payment_meta ?? {}}
        initialBilledTo={(invoice as any).billed_to ?? null}
        initialShippedTo={(invoice as any).shipped_to ?? null}
        initialItems={(invoice.items as InvoiceItem[]) ?? []}
        initialCharges={invoice as unknown as Record<string, unknown>}
        initialTerms={(invoice as any).terms ?? null}
        standardTerms={defaults.standardTerms}
        sellerGstin={defaults.sellerGstin}
      />
    </div>
  )
}
