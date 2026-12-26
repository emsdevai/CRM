import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import {
  Building2,
  Calendar,
  Download,
  FileText,
  Package,
  Phone,
  User,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getQuotationById, convertToInvoice } from '@/lib/actions/quotations'
import { PageHeader } from '@/components/shared/page-header'
import { QuotationStageBadge } from '@/components/shared/status-badge'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils'
import { highestDiscount } from '@/lib/quotation-rules'
import { withCataloguePrices } from '@/lib/server/catalogue-prices'
import { ApprovalActions } from '@/components/quotations/approval-actions'
import { QuotationStageActions } from '@/components/quotations/quotation-stage-actions'
import { QuotationAdminActions } from '@/components/quotations/quotation-admin-actions'
import type { QuotationItem } from '@/lib/types/database'
import { SafeImage as Image } from '@/components/shared/safe-image'
import { quotationLabel } from '@/lib/quotation'
import { getCurrentUserProfile, getRequestUser } from '@/lib/server/context'
import { getDocumentDefaults } from '@/lib/server/company'
import { computeDocumentTotals, parseTerms } from '@/lib/document-totals'
import { chargesFromRecord, resolveTaxChoice } from '@/lib/document-charges'
import { DocumentTotalsBox } from '@/components/shared/document-charges'
import { DocumentShare } from '@/components/shared/document-share'
import { QuotationOwnerSelect } from '@/components/quotations/quotation-owner'
import { quotationSharePath, whatsappNumber } from '@/lib/share-link'
import { shareSecret } from '@/lib/server/share-secret'
import { DEFAULT_QUOTATION_COMPANY } from '@/lib/documents/quotation-html'

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function QuotationDetailPage({ params }: PageProps) {
  const { id } = await params

  const supabase = await createClient()
  const { data: { user } } = await getRequestUser()
  if (!user) redirect('/login')

  const { profile: profile } = await getCurrentUserProfile()

  const role = profile?.role ?? 'salesperson'
  const isManagerOrAdmin = role === 'admin' || role === 'manager'

  const [{ data: quotation, error }, defaults] = await Promise.all([getQuotationById(id), getDocumentDefaults()])
  if (error || !quotation) notFound()

  // What the approver is being asked to allow.
  const pendingDiscount =
    quotation.stage === 'Pending Approval' && isManagerOrAdmin
      ? highestDiscount(await withCataloguePrices(supabase, (quotation.items as QuotationItem[]) ?? []))
      : 0

  // Extra charges, GST type and terms (blank until migration 0017 has been run).
  const record = quotation as unknown as Record<string, any>
  const charges = chargesFromRecord(record)
  const docTotals = computeDocumentTotals({
    items: (quotation.items as QuotationItem[]) ?? [],
    extraCharges: charges.extraCharges,
    extraChargesGstPct: charges.extraGst ? charges.extraGstPct : 0,
    freight: record.freight_charges,
  })
  const taxChoice = resolveTaxChoice(
    charges.taxType,
    {
      gstin: record.billed_to?.gst_number || record.customer?.gst_number,
      state: record.billed_to?.state || record.customer?.state || record.lead?.state,
    },
    defaults.sellerGstin,
  )
  const ownTerms = parseTerms(record.terms)

  const recipient = quotation.lead ?? quotation.customer
  const recipientHref = quotation.lead
    ? `/leads/${quotation.lead.id}`
    : quotation.customer
    ? `/customers/${quotation.customer.id}`
    : undefined

  const shortId = quotationLabel(quotation as { id: string; quote_no?: string | null })

  // The customer's link (WhatsApp / copy). Empty when the server has no signing secret.
  const secret = shareSecret()
  const sharePath = secret ? quotationSharePath(id, secret) : null
  const sharePhone =
    record.billed_to?.phone || record.customer?.phone || record.lead?.phone || null

  // Admins and managers can hand the quotation to someone else.
  let staff: { id: string; name: string; role?: string | null }[] = []
  if (isManagerOrAdmin) {
    const { data: people } = await supabase.from('profiles').select('id, name, role').order('name')
    staff = (people ?? []) as typeof staff
  }

  const quotationTitle = (quotation as any).title as string | null

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <PageHeader
        title={quotationTitle ? `${quotationTitle}` : `Quotation #${shortId}`}
        breadcrumb={[
          { label: 'Quotations', href: '/quotations' },
          { label: `#${shortId}` },
        ]}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link
              href={`/api/quotations/${id}/pdf`}
              target="_blank"
              prefetch={false}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-zinc-700 dark:text-zinc-300"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </Link>
            <DocumentShare
              kind="quotation"
              documentUrl={`/api/quotations/${id}/pdf`}
              sharePath={sharePath}
              whatsappTo={whatsappNumber(sharePhone)}
              customerName={recipient?.name ?? null}
              number={shortId}
              companyName={DEFAULT_QUOTATION_COMPANY.name}
            />
            <QuotationStageBadge stage={quotation.stage} />
            {/* Admin/manager can always edit; salesperson can edit their own non-final quotations */}
            {(role === 'admin' || role === 'manager' ||
              (quotation.created_by === user.id && !['Converted', 'Rejected'].includes(quotation.stage as string))
            ) && (
              <Link
                href={`/quotations/${id}/edit`}
                className="px-3 py-1.5 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-zinc-600 dark:text-zinc-300"
              >
                Edit
              </Link>
            )}
            {role === 'admin' && (
              <QuotationAdminActions quotationId={id} shortId={shortId} />
            )}
          </div>
        }
      />

      {/* ── Pending Approval banner ────────────────────────────────── */}
      {quotation.stage === 'Pending Approval' && isManagerOrAdmin && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              This quotation is awaiting your approval
            </p>
            <p className="text-xs text-amber-600 dark:text-amber-500 mt-0.5">
              Highest discount: {pendingDiscount}%, counting prices below the catalogue. Review the line items before approving.
            </p>
          </div>
          <ApprovalActions quotationId={id} />
        </div>
      )}

      {/* ── Rejection banner ───────────────────────────────────────── */}
      {quotation.stage === 'Rejected' && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 px-5 py-4 space-y-2">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300">
            Quotation Rejected
          </p>
          {quotation.reject_reason && (
            <p className="text-sm text-red-600 dark:text-red-400">
              Reason: {quotation.reject_reason}
            </p>
          )}
          <Link
            href={`/quotations/new${recipientHref ? `?leadId=${quotation.lead?.id ?? ''}&customerId=${quotation.customer?.id ?? ''}` : ''}`}
            className="inline-flex items-center gap-1.5 mt-1 text-sm font-medium text-red-700 dark:text-red-400 hover:underline"
          >
            <FileText className="w-3.5 h-3.5" />
            Create New Quotation
          </Link>
        </div>
      )}

      {/* ── Quotation info ─────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Recipient card */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 uppercase tracking-wide">
            <User className="w-3.5 h-3.5" />
            {quotation.lead ? 'Lead' : 'Customer'}
          </div>
          {recipient ? (
            <div>
              {recipientHref ? (
                <Link
                  href={recipientHref}
                  className="text-base font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  {recipient.name}
                </Link>
              ) : (
                <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  {recipient.name}
                </p>
              )}
              {(quotation.lead as { phone?: string } | null)?.phone && (
                <div className="flex items-center gap-1.5 mt-1.5 text-sm text-zinc-500">
                  <Phone className="w-3.5 h-3.5" />
                  {(quotation.lead as { phone: string }).phone}
                </div>
              )}
              {(quotation.customer as { phone?: string | null } | null)?.phone && (
                <div className="flex items-center gap-1.5 mt-1.5 text-sm text-zinc-500">
                  <Phone className="w-3.5 h-3.5" />
                  {(quotation.customer as { phone: string }).phone}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-zinc-400">No recipient</p>
          )}
        </div>

        {/* Creator card */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 uppercase tracking-wide">
            <Building2 className="w-3.5 h-3.5" />
            Owner
          </div>
          <div>
            <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {quotation.creator?.name ?? 'Unknown'}
            </p>
            {isManagerOrAdmin && staff.length > 0 && (
              <div className="mt-2">
                <QuotationOwnerSelect quotationId={id} ownerId={quotation.created_by ?? null} people={staff} />
              </div>
            )}
            {quotation.approver && (
              <p className="text-sm text-emerald-600 dark:text-emerald-400 mt-1">
                Approved by {quotation.approver.name}
              </p>
            )}
          </div>
        </div>

        {/* Date card */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 uppercase tracking-wide">
            <Calendar className="w-3.5 h-3.5" />
            Date
          </div>
          <div>
            <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {formatDate(quotation.created_at)}
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              {formatDateTime(quotation.created_at)}
            </p>
          </div>
        </div>
      </div>

      {/* ── Billed To / Ship To ────────────────────────────────────── */}
      {(() => {
        const bt = (quotation as any).billed_to as Record<string, string> | null
        const st = (quotation as any).shipped_to as Record<string, string> | null
        if (!bt?.name && !st?.name) return null
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-0 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="px-5 py-4 md:border-r border-zinc-100 dark:border-zinc-800">
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Billed To</p>
              {bt?.name ? (
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">{bt.name}</p>
                  {bt.gst_number && <p className="text-xs text-zinc-400">GSTIN: {bt.gst_number}</p>}
                  {bt.phone && <p className="text-zinc-500">{bt.phone}</p>}
                  {bt.address && <p className="text-zinc-500">{bt.address}</p>}
                  {(bt.city || bt.state || bt.pincode) && (
                    <p className="text-zinc-500">{[bt.city, bt.state, bt.pincode].filter(Boolean).join(', ')}</p>
                  )}
                </div>
              ) : <p className="text-sm text-zinc-400">—</p>}
            </div>
            <div className="px-5 py-4">
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Ship To</p>
              {st?.name ? (
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">{st.name}</p>
                  {st.phone && <p className="text-zinc-500">{st.phone}</p>}
                  {st.address && <p className="text-zinc-500">{st.address}</p>}
                  {(st.city || st.state || st.pincode) && (
                    <p className="text-zinc-500">{[st.city, st.state, st.pincode].filter(Boolean).join(', ')}</p>
                  )}
                </div>
              ) : <p className="text-sm text-zinc-400">—</p>}
            </div>
          </div>
        )
      })()}

      {/* ── Line items ─────────────────────────────────────────────── */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Line Items
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[800px]">
            <thead>
              <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30">
                <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500 w-60">Product</th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500 w-24">SKU</th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500 w-20">HSN</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Qty</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Unit Price</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Disc%</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">GST%</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-50 dark:divide-zinc-800/60">
              {(quotation.items as QuotationItem[]).map((item) => (
                <tr key={item.id} className="hover:bg-zinc-50/40 dark:hover:bg-zinc-800/20">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-md bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex-none flex items-center justify-center">
                        {item.image_url ? (
                          <Image
                            src={item.image_url}
                            alt={item.name}
                            width={36}
                            height={36}
                            className="object-cover w-full h-full"
                          />
                        ) : (
                          <Package className="w-4 h-4 text-zinc-400" />
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {item.name}
                        </p>
                        {(item.custom_description ?? (item as any).product?.description) && (
                          <p className="text-xs text-zinc-500 whitespace-pre-line max-w-xs mt-0.5">
                            {item.custom_description ?? (item as any).product?.description}
                          </p>
                        )}
                        {item.is_custom && (
                          <span className="text-xs text-violet-600 dark:text-violet-400">Custom</span>
                        )}
                        {quotation.stage === 'Sent' && item.product_id && (item as any).stock_taken != null && (
                          <p
                            className={
                              (item as any).stock_taken < item.qty
                                ? 'mt-0.5 text-xs font-medium text-amber-700'
                                : 'mt-0.5 text-xs text-emerald-700'
                            }
                          >
                            {(item as any).stock_taken < item.qty
                              ? `Only ${(item as any).stock_taken} of ${item.qty} in stock — ${(item as any).stock_taken} held`
                              : `${item.qty} held from stock`}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-zinc-500 font-mono">
                    {item.sku ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-sm text-zinc-500 font-mono">
                    {(item as any).product?.hsn_code ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-zinc-700 dark:text-zinc-300">
                    {item.qty}
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-zinc-700 dark:text-zinc-300">
                    {formatCurrency(item.unit_price)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {item.discount_pct > 0 ? (
                      <span className="text-sm text-red-600">{item.discount_pct}%</span>
                    ) : (
                      <span className="text-sm text-zinc-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-zinc-500">
                    {item.gst_pct}%
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(item.line_total ?? 0)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="flex justify-end border-t border-zinc-100 dark:border-zinc-800 p-5">
          <DocumentTotalsBox totals={docTotals} interState={taxChoice.interState} grandTotal={quotation.grand_total} />
        </div>
      </div>

      {/* ── Notes ──────────────────────────────────────────────────── */}
      {quotation.notes && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">Notes</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap">
            {quotation.notes}
          </p>
        </div>
      )}

      {/* ── Terms changed for this quotation ───────────────────────── */}
      {ownTerms.length > 0 && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">Terms and Conditions (this quotation)</h2>
          <ol className="list-decimal pl-5 space-y-0.5 text-sm text-zinc-600 dark:text-zinc-400">
            {ownTerms.map((term, index) => <li key={index}>{term}</li>)}
          </ol>
        </div>
      )}

      {/* ── Stage-based actions ────────────────────────────────────── */}
      <QuotationStageActions
        quotationId={id}
        stage={quotation.stage}
        userId={user.id}
        createdBy={quotation.created_by ?? ''}
        canManage={profile?.role === 'admin' || profile?.role === 'manager'}
      />
    </div>
  )
}
