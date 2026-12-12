import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Download, Package, Pencil, Phone, Printer, Truck } from 'lucide-react'
import { SafeImage as Image } from '@/components/shared/safe-image'
import { createClient } from '@/lib/supabase/server'
import { getInvoiceById } from '@/lib/actions/invoices'
import { PageHeader } from '@/components/shared/page-header'
import { PaymentBadge } from '@/components/shared/status-badge'
import { formatCurrency, formatDate } from '@/lib/utils'
import { PaymentStatusUpdater } from '@/components/invoices/payment-status-updater'
import { PaymentMethodUpdater } from '@/components/invoices/payment-method-updater'
import { InvoiceAdminActions } from '@/components/invoices/invoice-admin-actions'
import { DeliveryEditor } from '@/components/deliveries/delivery-editor'
import { DeliveryStatusBadge, DueLabel } from '@/components/deliveries/delivery-badge'
import { formatDay12, toISTDate, todayIST } from '@/lib/utils/dates'
import { quotationLabel } from '@/lib/quotation'
import { getCurrentUserProfile, getRequestUser } from '@/lib/server/context'
import { getDocumentDefaults } from '@/lib/server/company'
import { computeDocumentTotals, parseTerms } from '@/lib/document-totals'
import { chargesFromRecord, resolveTaxChoice } from '@/lib/document-charges'
import { DocumentTotalsBox } from '@/components/shared/document-charges'
import { DocumentShare } from '@/components/shared/document-share'
import { invoiceSharePath, whatsappNumber } from '@/lib/share-link'
import { shareSecret } from '@/lib/server/share-secret'
import { DEFAULT_QUOTATION_COMPANY } from '@/lib/documents/quotation-html'

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function InvoiceDetailPage({ params }: PageProps) {
  const { id } = await params

  const supabase = await createClient()
  const { data: { user } } = await getRequestUser()
  if (!user) redirect('/login')

  const { profile: profileData } = await getCurrentUserProfile()
  const role = profileData?.role ?? 'salesperson'

  const [{ data: invoice, error }, defaults] = await Promise.all([getInvoiceById(id), getDocumentDefaults()])
  if (error || !invoice) notFound()

  // Optional columns
  const freightCharges: number   = (invoice as any).freight_charges   ?? 0
  const paymentMode: string      = (invoice as any).payment_method    ?? (invoice as any).payment_mode ?? ''
  const paymentReference: string = (invoice as any).payment_reference ?? ''
  const paymentCardType: string  = (invoice as any).payment_card_type ?? ''
  const cardSurchargePct: number = (invoice as any).card_surcharge_pct ?? 0
  const paymentMeta: Record<string, string> = (invoice as any).payment_meta ?? {}
  // Extra charges, GST type and terms (blank until migration 0017 has been run).
  const record = invoice as unknown as Record<string, any>
  const charges = chargesFromRecord(record)
  const docTotals = computeDocumentTotals({
    items: (invoice.items as any[]) ?? [],
    extraCharges: charges.extraCharges,
    extraChargesGstPct: charges.extraGst ? charges.extraGstPct : 0,
    freight: freightCharges,
  })
  const taxChoice = resolveTaxChoice(
    charges.taxType,
    {
      gstin: record.billed_to?.gst_number || record.customer?.gst_number,
      state: record.billed_to?.state || record.customer?.state || record.lead?.state,
    },
    defaults.sellerGstin,
  )
  const invoiceTerms = parseTerms(record.terms)
  // Card surcharge: flat % of the bill before it + 18% GST on the card fee
  const itemsGrand    = docTotals.grandTotal
  const surchargeBase = cardSurchargePct > 0 ? itemsGrand * cardSurchargePct / 100 : 0
  const surchargeGst  = surchargeBase > 0 ? surchargeBase * 0.18 : 0
  const cardSurcharge = surchargeBase

  // Delivery tracking (migration 0015). `undefined` means the columns do not exist yet.
  const deliveryStatus: string | undefined = (invoice as any).delivery_status
  const expectedDeliveryDate: string | null = (invoice as any).expected_delivery_date ?? null
  const deliveredAt: string | null = (invoice as any).delivered_at ?? null
  const deliveryNotes: string | null = (invoice as any).delivery_notes ?? null
  const today = todayIST()

  // Stored address blocks (set via invoice edit) override live customer data
  const storedBilledTo: Record<string, string> | null = (invoice as any).billed_to ?? null
  const storedShippedTo: Record<string, string> | null = (invoice as any).shipped_to ?? null

  const customer = invoice.customer as {
    name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    city?: string | null
    state?: string | null
    gst_number?: string | null
    pincode?: string | null
  } | null

  type ItemWithHsn = {
    id: string
    name: string | null
    sku: string | null
    image_url: string | null
    qty: number | null
    unit_price: number | null
    discount_pct: number | null
    gst_pct: number | null
    line_total: number | null
    custom_description?: string | null
    product?: { id: string; hsn_code: string | null; description?: string | null } | null
    hsn_code?: string | null
  }

  const items = (invoice.items as ItemWithHsn[]) ?? []

  // The customer's link (WhatsApp / copy). Empty when the server has no signing secret.
  const secret = shareSecret()
  const sharePath = secret ? invoiceSharePath(id, secret) : null
  const sharePhone =
    storedBilledTo?.phone || customer?.phone || (invoice as any).lead?.phone || null
  const shareName = storedBilledTo?.name?.trim() || customer?.name || (invoice as any).lead?.name || null

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <PageHeader
        title={`Invoice ${invoice.invoice_no}`}
        breadcrumb={[
          { label: 'Invoices', href: '/invoices' },
          { label: invoice.invoice_no },
        ]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href={`/api/invoices/${id}/pdf`}
              target="_blank"
              className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-zinc-700 dark:text-zinc-300"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </Link>
            <Link
              href={`/api/invoices/${id}/pdf`}
              target="_blank"
              className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-zinc-700 dark:text-zinc-300"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </Link>
            <DocumentShare
              kind="invoice"
              documentUrl={`/api/invoices/${id}/pdf`}
              sharePath={sharePath}
              whatsappTo={whatsappNumber(sharePhone)}
              customerName={shareName}
              number={invoice.invoice_no}
              companyName={DEFAULT_QUOTATION_COMPANY.name}
            />
            <Link
              href={`/invoices/${id}/edit`}
              className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-zinc-700 dark:text-zinc-300"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit
            </Link>
            {role === 'admin' && (
              <InvoiceAdminActions
                invoiceId={id}
                invoiceNo={invoice.invoice_no}
                afterDelete="list"
              />
            )}
          </div>
        }
      />

      {/* ── Invoice Document ─────────────────────────────────────────── */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">

        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-800/20">
          <div>
            <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Jangid Brothers</h1>
            <p className="text-sm text-zinc-500 mt-0.5">Complete Furniture Retail</p>
          </div>
          <div className="text-right">
            <div className="inline-flex items-center px-3 py-1 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold tracking-widest uppercase mb-2">
              Proforma Invoice
            </div>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{invoice.invoice_no}</p>
            <p className="text-sm text-zinc-500">Date: {formatDate(invoice.invoice_date)}</p>
          </div>
        </div>

        {/* Billed To / Ship To — stored blocks (set in invoice edit) take priority */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-0 border-b border-zinc-100 dark:border-zinc-800">
          <div className="px-6 py-4 md:border-r border-zinc-100 dark:border-zinc-800">
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Billed To</p>
            {storedBilledTo?.name ? (
              <div className="space-y-1">
                <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{storedBilledTo.name}</p>
                {storedBilledTo.gst_number && <p className="text-xs text-zinc-500">GSTIN: {storedBilledTo.gst_number}</p>}
                {storedBilledTo.phone && (
                  <div className="flex items-center gap-1.5 text-sm text-zinc-500">
                    <Phone className="w-3.5 h-3.5" />{storedBilledTo.phone}
                  </div>
                )}
                {storedBilledTo.address && <p className="text-sm text-zinc-500">{storedBilledTo.address}</p>}
                {(storedBilledTo.city || storedBilledTo.state || storedBilledTo.pincode) && (
                  <p className="text-sm text-zinc-500">
                    {[storedBilledTo.city, storedBilledTo.state, storedBilledTo.pincode].filter(Boolean).join(', ')}
                  </p>
                )}
              </div>
            ) : customer ? (
              <div className="space-y-1">
                <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{customer.name}</p>
                {customer.gst_number && <p className="text-xs text-zinc-500">GSTIN: {customer.gst_number}</p>}
                {customer.phone && (
                  <div className="flex items-center gap-1.5 text-sm text-zinc-500">
                    <Phone className="w-3.5 h-3.5" />{customer.phone}
                  </div>
                )}
                {customer.address && <p className="text-sm text-zinc-500">{customer.address}</p>}
                {(customer.city || customer.state || customer.pincode) && (
                  <p className="text-sm text-zinc-500">
                    {[customer.city, customer.state, customer.pincode].filter(Boolean).join(', ')}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-zinc-400">No customer details</p>
            )}
          </div>

          <div className="px-6 py-4">
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wide mb-2">Ship To</p>
            {(() => {
              const s = storedShippedTo ?? (customer ? {
                name: customer.name, phone: customer.phone, address: customer.address,
                city: customer.city, state: customer.state, pincode: customer.pincode,
              } : null)
              if (!s?.name) return <p className="text-sm text-zinc-400">—</p>
              return (
                <div className="space-y-1">
                  <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{s.name}</p>
                  {s.phone && (
                    <div className="flex items-center gap-1.5 text-sm text-zinc-500">
                      <Phone className="w-3.5 h-3.5" />{s.phone}
                    </div>
                  )}
                  {s.address && <p className="text-sm text-zinc-500">{s.address}</p>}
                  {(s.city || s.state || s.pincode) && (
                    <p className="text-sm text-zinc-500">
                      {[s.city, s.state, s.pincode].filter(Boolean).join(', ')}
                    </p>
                  )}
                </div>
              )
            })()}
          </div>
        </div>

        {/* Delivery (editable inline) */}
        {deliveryStatus !== undefined && (
          <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="flex items-center gap-1.5 text-sm font-medium text-zinc-600 dark:text-zinc-400">
                <Truck className="w-4 h-4" aria-hidden="true" />
                Delivery
              </span>
              <DeliveryStatusBadge status={deliveryStatus} className="text-sm px-3 py-1" />
              {deliveryStatus === 'Delivered' ? (
                deliveredAt && (
                  <span className="text-sm text-emerald-700">
                    Delivered on {formatDay12(toISTDate(deliveredAt))}
                  </span>
                )
              ) : (
                <>
                  <span className="text-sm text-zinc-500">
                    Expected{' '}
                    {expectedDeliveryDate ? formatDay12(expectedDeliveryDate) : '— no date set'}
                  </span>
                  <DueLabel status={deliveryStatus} expectedDate={expectedDeliveryDate} today={today} className="text-sm" />
                </>
              )}
            </div>
            <DeliveryEditor
              invoiceId={id}
              status={deliveryStatus}
              expectedDate={expectedDeliveryDate}
              notes={deliveryNotes}
              variant="full"
            />
          </div>
        )}

        {/* Payment Status + Method (both editable inline) */}
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/20 dark:bg-zinc-800/10 space-y-3">
          {/* Status row */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-sm font-medium text-zinc-600 dark:text-zinc-400">Payment Status</span>
              <PaymentBadge status={invoice.payment_status} className="text-sm px-3 py-1" />
            </div>
            <PaymentStatusUpdater invoiceId={id} currentStatus={invoice.payment_status} />
          </div>

          {/* Editable payment method */}
          <PaymentMethodUpdater
            invoiceId={id}
            invoiceItems={items.map((item) => ({
              product_id: item.product?.id ?? null,
              custom_description: item.custom_description ?? null,
              name:        item.name         ?? '',
              sku:         item.sku          ?? '',
              image_url:   item.image_url    ?? null,
              qty:         item.qty          ?? 1,
              unit_price:  item.unit_price   ?? 0,
              discount_pct: item.discount_pct ?? 0,
              gst_pct:     item.gst_pct      ?? 0,
            }))}
            initialMethod={paymentMode}
            initialCardType={paymentCardType}
            initialSurchargePct={cardSurchargePct}
            initialReference={paymentReference}
            initialMeta={paymentMeta}
          />

          {freightCharges > 0 && (
            <p className="text-sm text-zinc-500">
              Freight Charges: <span className="font-medium text-zinc-800 dark:text-zinc-200">{formatCurrency(freightCharges)}</span>
            </p>
          )}
        </div>

        {/* Line items table */}
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[900px]">
            <thead>
              <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/20">
                <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500 w-8">#</th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500">Product</th>
                <th className="px-4 py-2.5 text-center text-xs font-medium text-zinc-500">HSN</th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500">SKU</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Qty</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Unit Price</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Discount</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Taxable</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">GST%</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">GST Amt</th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-zinc-500">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-50 dark:divide-zinc-800/60">
              {items.map((item, idx) => {
                const lineBase = (item.qty ?? 0) * (item.unit_price ?? 0)
                const lineDiscount = lineBase * ((item.discount_pct ?? 0) / 100)
                const taxable = lineBase - lineDiscount
                const gstAmt = taxable * ((item.gst_pct ?? 0) / 100)
                const hsnCode = item.product?.hsn_code ?? item.hsn_code ?? ''

                return (
                  <tr key={item.id} className="hover:bg-zinc-50/40 dark:hover:bg-zinc-800/20">
                    <td className="px-4 py-3 text-xs text-zinc-400">{idx + 1}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-md bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex-none flex items-center justify-center">
                          {item.image_url ? (
                            <Image src={item.image_url} alt={item.name ?? ''} width={32} height={32} className="object-cover w-full h-full" />
                          ) : (
                            <Package className="w-3.5 h-3.5 text-zinc-400" />
                          )}
                        </div>
                        <div>
                          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{item.name ?? '—'}</span>
                          {(item.custom_description ?? item.product?.description) && (
                            <p className="text-xs text-zinc-500 whitespace-pre-line max-w-xs mt-0.5">
                              {item.custom_description ?? item.product?.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center text-xs font-mono text-zinc-500">
                      {hsnCode || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-zinc-400">{item.sku ?? '—'}</td>
                    <td className="px-4 py-3 text-right text-sm text-zinc-700 dark:text-zinc-300">{item.qty ?? 0}</td>
                    <td className="px-4 py-3 text-right text-sm text-zinc-700 dark:text-zinc-300">{formatCurrency(item.unit_price ?? 0)}</td>
                    <td className="px-4 py-3 text-right">
                      {(item.discount_pct ?? 0) > 0 ? (
                        <span className="text-sm text-red-600">
                          −{formatCurrency(lineDiscount)}
                          <span className="text-xs text-zinc-400 ml-1">({item.discount_pct}%)</span>
                        </span>
                      ) : (
                        <span className="text-sm text-zinc-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-zinc-700 dark:text-zinc-300">{formatCurrency(taxable)}</td>
                    <td className="px-4 py-3 text-right text-sm text-zinc-500">{item.gst_pct ?? 0}%</td>
                    <td className="px-4 py-3 text-right text-sm text-zinc-700 dark:text-zinc-300">{formatCurrency(gstAmt)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{formatCurrency(item.line_total ?? 0)}</span>
                    </td>
                  </tr>
                )
              })}
              {/* Freight charges row */}
              {freightCharges > 0 && (
                <tr className="hover:bg-blue-50/30 bg-blue-50/10">
                  <td className="px-4 py-3 text-xs text-zinc-400">{items.length + 1}</td>
                  <td className="px-4 py-3" colSpan={6}>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-md bg-blue-50 border border-blue-100 flex-none flex items-center justify-center">
                        <span className="text-blue-500 text-xs font-bold">🚚</span>
                      </div>
                      <div>
                        <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Freight / Delivery Charges</span>
                        <div className="text-xs text-zinc-400">Shipping and handling</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-zinc-400" colSpan={3}>—</td>
                  <td className="px-4 py-3 text-right">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{formatCurrency(freightCharges)}</span>
                  </td>
                </tr>
              )}
              {/* Card surcharge row — flat % of post-GST total + 18% GST on card fee */}
              {surchargeBase > 0 && (
                <tr className="hover:bg-amber-50/30 bg-amber-50/20">
                  <td className="px-4 py-3 text-xs text-zinc-400">{items.length + (freightCharges > 0 ? 2 : 1)}</td>
                  <td className="px-4 py-3" colSpan={6}>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-md bg-amber-50 border border-amber-100 flex-none flex items-center justify-center">
                        <span className="text-amber-500 text-xs font-bold">%</span>
                      </div>
                      <div>
                        <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          Card Processing Charge ({paymentCardType || 'Card'})
                        </span>
                        <div className="text-xs text-zinc-400">{cardSurchargePct}% of total (after GST) + 18% GST on card charge</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-zinc-400" colSpan={3}>—</td>
                  <td className="px-4 py-3 text-right">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{formatCurrency(cardSurcharge)}</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Totals summary */}
        <div className="flex justify-end px-6 py-5 border-t border-zinc-100 dark:border-zinc-800">
          <DocumentTotalsBox
            totals={docTotals}
            interState={taxChoice.interState}
            grandTotal={invoice.grand_total ?? 0}
            className="sm:w-80 max-w-none"
          >
            {cardSurcharge > 0 && (
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-zinc-500">Card Charge ({cardSurchargePct}%)</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">{formatCurrency(cardSurcharge)}</span>
              </div>
            )}
            {surchargeGst > 0 && (
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-zinc-500">GST on Card Charge (18%)</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">{formatCurrency(surchargeGst)}</span>
              </div>
            )}
          </DocumentTotalsBox>
        </div>
      </div>

      {/* ── Terms printed on this invoice ──────────────────────────── */}
      {invoiceTerms.length > 0 && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-2">Terms and Conditions</h2>
          <ol className="list-decimal pl-5 space-y-0.5 text-sm text-zinc-600 dark:text-zinc-400">
            {invoiceTerms.map((term, index) => <li key={index}>{term}</li>)}
          </ol>
        </div>
      )}

      {/* ── Quotation link ─────────────────────────────────────────── */}
      {(() => {
        const inv = invoice as unknown as { quotation?: { id: string; quote_no?: string | null } | null }
        return inv.quotation ? (
          <div className="text-sm text-zinc-500">
            Converted from{' '}
            <Link href={`/quotations/${inv.quotation.id}`} className="text-blue-600 hover:underline dark:text-blue-400">
              Quotation {quotationLabel(inv.quotation)}
            </Link>
          </div>
        ) : null
      })()}
    </div>
  )
}
