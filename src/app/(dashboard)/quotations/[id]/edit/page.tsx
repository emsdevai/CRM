import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getQuotationById } from '@/lib/actions/quotations'
import { PageHeader } from '@/components/shared/page-header'
import { QuotationEditForm } from '@/components/quotations/quotation-edit-form'
import type { QuotationItem } from '@/lib/types/database'
import { quotationDay, quotationLabel } from '@/lib/quotation'
import { getCurrentUserProfile, getRequestUser } from '@/lib/server/context'
import { getDocumentDefaults } from '@/lib/server/company'

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function QuotationEditPage({ params }: PageProps) {
  const { id } = await params

  const supabase = await createClient()
  const { data: { user } } = await getRequestUser()
  if (!user) redirect('/login')

  const { profile: profile } = await getCurrentUserProfile()

  const role = profile?.role ?? 'salesperson'

  const [{ data: quotation, error }, defaults] = await Promise.all([getQuotationById(id), getDocumentDefaults()])
  if (error || !quotation) notFound()

  const shortId = quotationLabel(quotation as { id: string; quote_no?: string | null })

  const lead     = quotation.lead     as { id: string; name: string } | null
  const customer = quotation.customer as { id: string; name: string } | null

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <PageHeader
        title={`Edit Quotation #${shortId}`}
        breadcrumb={[
          { label: 'Quotations', href: '/quotations' },
          { label: `#${shortId}`, href: `/quotations/${id}` },
          { label: 'Edit' },
        ]}
      />

      <QuotationEditForm
        quotationId={id}
        initialTitle={(quotation as any).title ?? ''}
        initialNotes={quotation.notes ?? ''}
        initialDate={quotationDay(quotation)}
        initialStage={quotation.stage}
        initialFreightCharges={quotation.freight_charges ?? 0}
        initialLeadId={lead?.id ?? null}
        initialLeadName={lead?.name ?? null}
        initialCustomerId={customer?.id ?? null}
        initialCustomerName={customer?.name ?? null}
        initialBilledTo={(quotation as any).billed_to ?? null}
        initialShippedTo={(quotation as any).shipped_to ?? null}
        initialItems={(quotation.items as QuotationItem[]) ?? []}
        isAdmin={role === 'admin'}
        initialCharges={quotation as unknown as Record<string, unknown>}
        initialTerms={(quotation as any).terms ?? null}
        standardTerms={defaults.standardTerms}
        sellerGstin={defaults.sellerGstin}
      />
    </div>
  )
}
