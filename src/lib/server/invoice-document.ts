// =============================================================================
// Builds the printable invoice. Used by the staff route (/api/invoices/…/pdf,
// with the signed-in user's own access) and by the customer's share link (/i/…).
//
// Staff get the payment controls above the document. The customer's view has
// none of them (no controls, no script that can change anything): only
// "Download PDF" and "Print", and a description of the page so that WhatsApp
// shows a preview card for the link.
// =============================================================================
import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import QRCode from 'qrcode'
import { documentImage } from '@/lib/utils/document-image'
import { DEFAULT_QUOTATION_COMPANY, escapeHtml } from '@/lib/documents/quotation-html'
import { computeDocumentTotals, normalizeTaxType, parseTerms } from '@/lib/document-totals'
import { resolveGstSupply, DEFAULT_SELLER_GSTIN } from '@/lib/gst'
import { BUSINESS_TIME_ZONE, toISTDate } from '@/lib/utils/dates'

// Everything typed by staff or customers (names, addresses, SKUs, references) is
// escaped before it goes into the page. Nothing typed is put into the page's script.
const esc = escapeHtml

/** Only web, same-site and inline images may be used as an <img> source. */
function safeImageSrc(src: string | null | undefined): string | null {
  if (!src) return null
  return /^(https?:\/\/|\/(?!\/)|data:image\/(png|jpe?g|webp|gif|avif);base64,)/i.test(src.trim()) ? src.trim() : null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COMPANY_NAME = DEFAULT_QUOTATION_COMPANY.name

export interface InvoiceCustomerView {
  /** Page that hands over the PDF file. */
  pdfHref: string
  /** Full address of this page, and of the picture for the preview card. */
  pageUrl: string
  imageUrl: string
}

export interface InvoiceDocument {
  html: string
  nonce: string
}

/**
 * Null when the invoice does not exist or `supabase` may not read it.
 * `customerView` is given by the customer's share link only.
 */
export async function renderInvoiceDocument(
  supabase: SupabaseClient<any, any, any>,
  id: string,
  customerView?: InvoiceCustomerView,
): Promise<InvoiceDocument | null> {
  // The id is echoed into inline script below, so accept nothing but a UUID.
  if (!UUID.test(id)) return null
  const nonce = randomBytes(16).toString('base64')

  // Fetch invoice with items + customer + lead + salesperson
  const { data: invoice, error } = await supabase
    .from('invoices')
    .select(
      `
      *,
      items:invoice_items(*, product:products(id, hsn_code, description)),
      customer:customers(id, name, phone, email, address, city, state, gst_number, pincode),
      lead:leads(id, name, phone, email, city, state),
      salesperson:profiles!invoices_salesperson_id_fkey(id, name, phone)
      `,
    )
    .eq('id', id)
    .single()

  if (error || !invoice) return null

  const fmt = (v: number | null) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(v ?? 0)

  // Tax rows keep their paise, so CGST + SGST add up to the GST charged.
  const fmt2 = (v: number | null) => {
    const rounded = Math.round((v ?? 0) * 100) / 100
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(rounded)
  }

  // Dates are the shop's (India) dates, whatever time zone the server runs in.
  const fmtDate = (d: string) =>
    new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: BUSINESS_TIME_ZONE,
    }).format(new Date(d))

  type InvoiceItemWithProduct = {
    id: string
    name: string | null
    sku: string | null
    qty: number | null
    unit_price: number | null
    discount_pct: number | null
    gst_pct: number | null
    line_total: number | null
    image_url: string | null
    custom_description?: string | null
    product: { id: string; hsn_code: string | null; description?: string | null } | null
  }

  type BilledParty = {
    name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    city?: string | null
    state?: string | null
    gst_number?: string | null
    pincode?: string | null
  }

  const items: InvoiceItemWithProduct[] = (invoice.items as InvoiceItemWithProduct[]) ?? []
  const recordParty = (invoice.customer as BilledParty | null) ?? (invoice.lead as BilledParty | null)
  // An address block saved on the invoice wins over the live customer record.
  const savedBilledTo = (invoice as any).billed_to as BilledParty | null
  const savedShippedTo = (invoice as any).shipped_to as BilledParty | null
  const customer: BilledParty | null = savedBilledTo?.name?.trim()
    ? { ...savedBilledTo, email: savedBilledTo.email ?? recordParty?.email ?? null }
    : recordParty
  const shipTo: BilledParty | null = savedShippedTo?.name?.trim() ? savedShippedTo : customer

  // Freight + payment mode (new optional columns — graceful fallback to 0/null)
  const freightCharges: number = (invoice as any).freight_charges ?? 0
  const paymentMode: string = (invoice as any).payment_mode ?? ''
  const paymentReference: string = (invoice as any).payment_reference ?? ''
  const cardSurchargePct: number = (invoice as any).card_surcharge_pct ?? 0

  // Totals, worked out from the lines so every row adds up to the next.
  const docTotals = computeDocumentTotals({
    items,
    extraCharges: Number((invoice as any).extra_charges ?? 0),
    extraChargesGstPct: Number((invoice as any).extra_charges_gst_pct ?? 0),
    freight: freightCharges,
  })
  const subtotal = docTotals.gross
  const discountTotal = docTotals.discount
  const gstTotal = docTotals.gst

  // CGST + SGST inside Rajasthan, IGST to any other state: the GST type chosen on
  // the invoice first, otherwise the customer's GSTIN, otherwise their state.
  const supply = resolveGstSupply({
    sellerGstin: DEFAULT_SELLER_GSTIN,
    buyerGstin: customer?.gst_number ?? recordParty?.gst_number ?? '',
    buyerState: customer?.state ?? recordParty?.state ?? '',
  })
  const interState = (normalizeTaxType((invoice as any).tax_type) ?? supply.type) === 'inter'
  const rate = docTotals.uniformGstPct
  const rateLabel = (share: number) => (rate !== null ? ` (${Math.round(rate * share * 100) / 100}%)` : '')
  const terms = parseTerms((invoice as any).terms)

  // Card surcharge: flat % of the bill before it, then 18% GST on the card fee
  const itemsGrand      = docTotals.grandTotal
  const surchargeBase   = cardSurchargePct > 0 ? itemsGrand * cardSurchargePct / 100 : 0
  const surchargeGst    = surchargeBase > 0 ? surchargeBase * 0.18 : 0
  const cardSurcharge   = surchargeBase
  const grandTotal: number = (invoice.grand_total as number) ?? (itemsGrand + cardSurcharge + surchargeGst)
  const paymentCardType: string = (invoice as any).payment_card_type ?? ''

  // Product photos are shown from a small cached copy (see document-image.ts) instead
  // of being downloaded at full size and embedded, which made this page slow to open.

  const itemRows = items
    .map((item, idx) => {
      const lineBase = (item.qty ?? 0) * (item.unit_price ?? 0)
      const lineDiscount = lineBase * ((item.discount_pct ?? 0) / 100)
      const taxable = lineBase - lineDiscount
      const gstAmt = taxable * ((item.gst_pct ?? 0) / 100)
      const hsnCode = item.product?.hsn_code ?? (item as any).hsn_code ?? ''

      return `
      <tr>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;font-size:12px;color:#888;text-align:center">${idx + 1}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0">
          <div style="display:flex;align-items:center;gap:10px">
            ${(() => {
                const image = documentImage(item.image_url)
                const src = safeImageSrc(image?.src)
                const fallback = safeImageSrc(image?.fallback)
                return src
                  ? `<img src="${esc(src)}"${fallback && fallback !== src ? ` data-fallback="${esc(fallback)}"` : ''} alt="" style="width:60px;height:60px;object-fit:cover;border-radius:6px;border:1px solid #e8e8e8;flex-shrink:0" />`
                  : `<div style="width:60px;height:60px;border-radius:6px;background:#f4f4f4;border:1px solid #e8e8e8;flex-shrink:0"></div>`
              })()
            }
            <div style="min-width:0;overflow-wrap:anywhere">
              <div style="font-size:13px;font-weight:600;color:#111;line-height:1.3">${esc(item.name ?? '—')}</div>
              ${(() => {
                const description = (typeof item.custom_description === 'string' ? item.custom_description : item.product?.description ?? '').trim()
                return description
                  ? `<div style="font-size:11px;color:#444;margin-top:2px;white-space:pre-line">${esc(description.length > 400 ? `${description.slice(0, 399)}…` : description)}</div>`
                  : ''
              })()}
              ${item.sku ? `<div style="font-size:10px;color:#888;font-family:monospace;margin-top:2px">${esc(item.sku)}</div>` : ''}
            </div>
          </div>
        </td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:center;font-size:11px;color:#555;font-family:monospace">${esc(hsnCode || '—')}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:center;font-size:13px">${esc(item.qty ?? 0)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px">${fmt(item.unit_price)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px;color:${(item.discount_pct ?? 0) > 0 ? '#dc2626' : '#aaa'}">
          ${(item.discount_pct ?? 0) > 0 ? `−${fmt(lineDiscount)}<br/><span style="font-size:10px">(${esc(item.discount_pct)}%)</span>` : '—'}
        </td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px">${fmt(taxable)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:center;font-size:12px;color:#555">${esc(item.gst_pct ?? 0)}%</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px">${fmt(gstAmt)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px;font-weight:600">${fmt(item.line_total)}</td>
      </tr>`
    })
    .join('')

  // Card surcharge row: base fee + GST on the fee
  const surchargeRow = surchargeBase > 0 ? `
      <tr style="background:#fffbeb">
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;font-size:12px;color:#888;text-align:center">${items.length + 1}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0" colspan="6">
          <div style="font-size:13px;font-weight:600;color:#111;line-height:1.3">Card Processing Charge (${esc(paymentCardType || 'Card')})</div>
          <div style="font-size:10px;color:#888;margin-top:2px">${esc(cardSurchargePct)}% of total (after GST) + 18% GST on card charge</div>
        </td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:center;font-size:12px;color:#555">18%</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px">${fmt(surchargeGst)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:center;font-size:12px;color:#aaa">—</td>
        <td style="padding:8px 6px;border-bottom:1px solid #f0f0f0;text-align:right;font-size:13px;font-weight:600">${fmt(cardSurcharge + surchargeGst)}</td>
      </tr>` : ''

  const paymentStatusColor: Record<string, string> = {
    Paid: '#059669',
    'Partially Paid': '#2563eb',
    Pending: '#d97706',
  }
  const statusColor = paymentStatusColor[invoice.payment_status as string] ?? '#666'

  const billedToHtml = customer
    ? `<div style="font-size:15px;font-weight:700;color:#111">${esc(customer.name)}</div>
       ${customer.phone ? `<div style="font-size:12px;color:#555;margin-top:3px">📞 ${esc(customer.phone)}</div>` : ''}
       ${customer.email ? `<div style="font-size:12px;color:#555;margin-top:2px">✉ ${esc(customer.email)}</div>` : ''}
       ${(customer as any).gst_number ? `<div style="font-size:12px;color:#555;margin-top:2px">GSTIN: ${esc((customer as any).gst_number)}</div>` : ''}
       ${customer.address ? `<div style="font-size:12px;color:#555;margin-top:2px">${esc(customer.address)}</div>` : ''}
       ${(customer.city || customer.state || (customer as any).pincode) ? `<div style="font-size:12px;color:#555;margin-top:2px">${esc([customer.city, customer.state, (customer as any).pincode].filter(Boolean).join(', '))}</div>` : ''}`
    : '<div style="font-size:12px;color:#aaa">—</div>'

  const shipToHtml = shipTo
    ? `<div style="font-size:15px;font-weight:700;color:#111">${esc(shipTo.name)}</div>
       ${shipTo.phone ? `<div style="font-size:12px;color:#555;margin-top:3px">📞 ${esc(shipTo.phone)}</div>` : ''}
       ${shipTo.address ? `<div style="font-size:12px;color:#555;margin-top:2px">${esc(shipTo.address)}</div>` : ''}
       ${(shipTo.city || shipTo.state || shipTo.pincode) ? `<div style="font-size:12px;color:#555;margin-top:2px">${esc([shipTo.city, shipTo.state, shipTo.pincode].filter(Boolean).join(', '))}</div>` : ''}`
    : '<div style="font-size:12px;color:#aaa">—</div>'


  // The QR in the header carries the invoice number, customer, amount and date.
  // It is drawn here, on the server, as a picture inside the page, so it shows on
  // screen, in print and in the PDF without loading anything from another site.
  const qrText = `INV:${invoice.invoice_no}|CUST:${(customer?.name ?? '').replace(/[|]/g, '')}|AMT:${grandTotal.toFixed(0)}|DT:${invoice.invoice_date ? toISTDate(invoice.invoice_date) : ''}`
  const qrImage = await QRCode.toDataURL(qrText, { errorCorrectionLevel: 'M', margin: 0, width: 288 }).catch(() => null)

  // ── Staff only: payment controls above the document ───────────────────────
  const staffPanel = customerView ? '' : `  <!-- ── Toolbar (hidden in print) ──────────────────────────────────────── -->
  <div class="no-print" style="background:#f8f8f8;border:1px solid #e0e0e0;border-radius:10px;padding:14px 16px;margin-bottom:20px">
    <div style="display:flex;align-items:flex-start;gap:24px;flex-wrap:wrap">

      <!-- Payment status -->
      <div>
        <div style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Payment Status</div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <select id="paymentSelect" style="padding:6px 10px;border:1px solid #ddd;border-radius:7px;font-size:13px;color:#111;background:#fff">
            <option value="Pending" ${invoice.payment_status === 'Pending' ? 'selected' : ''}>Pending</option>
            <option value="Partially Paid" ${invoice.payment_status === 'Partially Paid' ? 'selected' : ''}>Partially Paid</option>
            <option value="Paid" ${invoice.payment_status === 'Paid' ? 'selected' : ''}>Paid</option>
          </select>
          <button onclick="updatePayment()" id="updatePaymentBtn"
            style="padding:6px 14px;background:#9c4a1a;color:#fff;border:none;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">
            Update
          </button>
          <span id="paymentMsg" style="font-size:12px;color:#059669;display:none">✓ Saved</span>
        </div>
      </div>

      <!-- Payment mode -->
      <div>
        <div style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Payment Mode</div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <select id="paymentModeSelect" onchange="onModeChange()"
            style="padding:6px 10px;border:1px solid #ddd;border-radius:7px;font-size:13px;color:#111;background:#fff">
            <option value="" ${!paymentMode ? 'selected' : ''}>— Select —</option>
            <option value="Cash" ${paymentMode === 'Cash' ? 'selected' : ''}>Cash</option>
            <option value="UPI" ${paymentMode === 'UPI' ? 'selected' : ''}>UPI</option>
            <option value="Card" ${paymentMode === 'Card' ? 'selected' : ''}>Card</option>
            <option value="Bank Transfer" ${paymentMode === 'Bank Transfer' ? 'selected' : ''}>Bank Transfer</option>
          </select>
          <input id="paymentRef" type="text" placeholder="Transaction / Reference ID"
            value="${esc(paymentReference)}"
            style="padding:6px 10px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:200px;display:none" />
          <span id="cardSurchargeWrap" style="display:none">
            <input id="cardSurchargePct" type="number" min="0" max="10" step="0.5"
              value="${esc(cardSurchargePct)}"
              placeholder="Card surcharge %"
              style="padding:6px 10px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:140px" />
            <span style="font-size:12px;color:#666;margin-left:4px">% surcharge</span>
          </span>
          <button onclick="savePaymentMode()" id="saveModeBtn"
            style="padding:6px 14px;background:#059669;color:#fff;border:none;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">
            Save
          </button>
        </div>
      </div>

      <!-- Freight -->
      <div>
        <div style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px">Freight Charges (excl. GST)</div>
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:13px;color:#555">₹</span>
          <input id="freightInput" type="number" min="0" step="1"
            value="${esc(freightCharges)}"
            style="padding:6px 10px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:120px" />
          <button onclick="saveFreight()" id="saveFreightBtn"
            style="padding:6px 14px;background:#059669;color:#fff;border:none;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">
            Save
          </button>
          <span id="freightMsg" style="font-size:12px;color:#059669;display:none">✓ Saved</span>
        </div>
      </div>

      <!-- Print -->
      <div style="margin-left:auto;display:flex;align-items:flex-end">
        <button onclick="window.print()"
          style="padding:8px 20px;background:#111;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer">
          Print / Save PDF
        </button>
      </div>
    </div>
  </div>`

  const staffScript = customerView ? '' : `    // Show/hide fields based on payment mode
    function onModeChange() {
      const mode = document.getElementById('paymentModeSelect').value
      const refWrap = document.getElementById('paymentRef')
      const cardWrap = document.getElementById('cardSurchargeWrap')
      refWrap.style.display = (mode === 'UPI' || mode === 'Card' || mode === 'Bank Transfer') ? 'block' : 'none'
      cardWrap.style.display = (mode === 'Card') ? 'inline' : 'none'
    }
    // Init on load
    onModeChange()

    async function updatePayment() {
      const select = document.getElementById('paymentSelect')
      const btn = document.getElementById('updatePaymentBtn')
      const msg = document.getElementById('paymentMsg')
      btn.disabled = true; btn.textContent = '...'
      try {
        const res = await fetch('/api/invoices/${id}/payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: select.value }),
        })
        if (res.ok) {
          msg.style.display = 'inline'
          const colors = { 'Paid': '#059669', 'Partially Paid': '#2563eb', 'Pending': '#d97706' }
          const badge = document.getElementById('paymentBadge')
          if (badge) {
            badge.style.color = colors[select.value] || '#666'
            badge.style.borderColor = colors[select.value] || '#666'
            badge.textContent = select.value
          }
          setTimeout(() => { msg.style.display = 'none' }, 2500)
        } else {
          alert('Failed to update. Please try from the invoice page.')
        }
      } catch(e) { alert('Network error.') }
      btn.disabled = false; btn.textContent = 'Update'
    }

    async function savePaymentMode() {
      const mode = document.getElementById('paymentModeSelect').value
      const ref = document.getElementById('paymentRef').value
      const surcharge = parseFloat(document.getElementById('cardSurchargePct').value) || 0
      const btn = document.getElementById('saveModeBtn')
      btn.disabled = true; btn.textContent = '...'
      try {
        const res = await fetch('/api/invoices/${id}/payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ payment_mode: mode, payment_reference: ref, card_surcharge_pct: surcharge }),
        })
        if (!res.ok) alert('Failed to save payment mode.')
      } catch(e) { alert('Network error.') }
      btn.disabled = false; btn.textContent = 'Save'
    }

    async function saveFreight() {
      const freight = parseFloat(document.getElementById('freightInput').value) || 0
      const btn = document.getElementById('saveFreightBtn')
      const msg = document.getElementById('freightMsg')
      btn.disabled = true; btn.textContent = '...'
      try {
        const res = await fetch('/api/invoices/${id}/payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ freight_charges: freight }),
        })
        if (res.ok) {
          msg.style.display = 'inline'
          setTimeout(() => { msg.style.display = 'none' }, 2500)
        } else {
          alert('Failed to save freight. Please try again.')
        }
      } catch(e) { alert('Network error.') }
      btn.disabled = false; btn.textContent = 'Save'
    }`

  // ── Customer only: a plain bar, nothing that can change the invoice ───────
  const customerToolbar = customerView
    ? `<div class="no-print customer-bar">
    <a class="primary" href="${esc(customerView.pdfHref)}">Download PDF</a>
    <button type="button" id="print-button">Print</button>
  </div>`
    : ''
  const customerScript = "document.getElementById('print-button').addEventListener('click', function () { window.print() })"

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex" />
  <title>Invoice ${esc(invoice.invoice_no)}${customer?.name ? ` - ${esc(customer.name)}` : ''}</title>${
    customerView
      ? `
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${esc(COMPANY_NAME)}" />
  <meta property="og:title" content="${esc(`Invoice ${invoice.invoice_no} | ${COMPANY_NAME}`)}" />
  <meta property="og:description" content="Tap to open your invoice" />
  <meta property="og:url" content="${esc(customerView.pageUrl)}" />
  <meta property="og:image" content="${esc(customerView.imageUrl)}" />
  <meta name="twitter:card" content="summary" />`
      : ''
  }
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
      color: #111;
      background: #fff;
      padding: 0;
      font-size: 14px;
      line-height: 1.5;
    }
    .invoice-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding-bottom: 20px;
      border-bottom: 2.5px solid #111;
      margin-bottom: 20px;
    }
    .company-name { font-size: 22px; font-weight: 800; color: #111; letter-spacing: -0.5px; }
    .company-tagline { font-size: 11px; color: #888; margin-top: 2px; }
    .invoice-badge {
      display: inline-block;
      background: #111;
      color: #fff;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 2px;
      text-transform: uppercase;
      padding: 4px 12px;
      border-radius: 20px;
      margin-bottom: 6px;
    }
    .invoice-number { font-size: 16px; font-weight: 700; color: #111; }
    .invoice-date { font-size: 12px; color: #666; }
    .billing-section {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-bottom: 20px;
      padding: 16px;
      background: #fafafa;
      border-radius: 10px;
      border: 1px solid #eee;
    }
    .section-label {
      font-size: 9px;
      font-weight: 700;
      color: #999;
      text-transform: uppercase;
      letter-spacing: 1.5px;
      margin-bottom: 6px;
    }
    .payment-badge {
      display: inline-block;
      padding: 5px 14px;
      border-radius: 20px;
      font-size: 12px;
      font-weight: 700;
      border: 2px solid;
      margin-bottom: 16px;
    }
    table { width: 100%; border-collapse: collapse; }
    thead tr { background: #f5f5f5; }
    thead th {
      padding: 9px 6px;
      text-align: left;
      font-size: 10px;
      font-weight: 700;
      color: #666;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border-bottom: 2px solid #e0e0e0;
    }
    thead th.text-right { text-align: right; }
    thead th.text-center { text-align: center; }
    .totals-table { margin-left: auto; width: 280px; margin-top: 16px; }
    .totals-table td { padding: 4px 0; font-size: 13px; }
    .totals-table td:last-child { text-align: right; font-weight: 500; }
    .grand-total-row td {
      font-size: 17px;
      font-weight: 800;
      padding-top: 10px;
      border-top: 2.5px solid #111;
    }
    .footer {
      margin-top: 36px;
      padding-top: 14px;
      border-top: 1px solid #eee;
      text-align: center;
      font-size: 11px;
      color: #bbb;
    }
    /* The document itself: a fixed width, so it looks the same on every screen and in the PDF.
       On a narrow screen the script at the end shrinks it to fit. */
    .sheet { width: 900px; margin: 0 auto; padding: 32px; background: #fff; }
    .no-print { margin: 16px; }
    .customer-bar {
      position: sticky; top: 0; z-index: 10; display: flex; gap: 8px; justify-content: center;
      margin: 0; padding: 10px 12px; background: #1f1f23;
    }
    .customer-bar a, .customer-bar button {
      font: inherit; font-size: 13px; font-weight: 600; color: #fff; background: #3a3a41; border: 0;
      border-radius: 8px; padding: 7px 14px; cursor: pointer; text-decoration: none;
    }
    .customer-bar .primary { background: #9c4a1a; }
    @media print {
      /* The same sheet as on screen, scaled to the width of the paper (A4 less 1 cm
         margins is 718px wide), so the columns keep the room they have on screen. */
      body { padding: 0; }
      .sheet { width: 836px; margin: 0; padding: 0; zoom: 0.858 !important; }
      .no-print { display: none !important; }
      @page { margin: 1cm; size: A4; }
    }
    .qr { display: block; image-rendering: pixelated; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  </style>
</head>
<body>

  ${customerView ? customerToolbar : staffPanel}

  <div class="sheet">
  <!-- ── Invoice Header ──────────────────────────────────────────────────── -->
  <div class="invoice-header">
    <div>
      <div class="company-name">Jangid Brothers</div>
      <div class="company-tagline">Complete Furniture Retail</div>
    </div>
    <div style="text-align:right;display:flex;align-items:flex-start;gap:16px">
      <div>
        <div class="invoice-badge">Proforma Invoice</div>
        <div class="invoice-number">${esc(invoice.invoice_no)}</div>
        <div class="invoice-date">Date: ${fmtDate(invoice.invoice_date)}</div>
      </div>
${qrImage ? `<img class="qr" src="${qrImage}" alt="" width="72" height="72" style="width:72px;height:72px;flex-shrink:0" />` : ''}
    </div>
  </div>

  <!-- ── Billing / Shipping Section ─────────────────────────────────────── -->
  <div class="billing-section">
    <div>
      <div class="section-label">Billed To</div>
      ${billedToHtml}
    </div>
    <div>
      <div class="section-label">Ship To</div>
      ${shipToHtml}
    </div>
  </div>

  <!-- ── Payment Status Badge ────────────────────────────────────────────── -->
  <div>
    <span class="payment-badge" id="paymentBadge"
      style="color:${statusColor};border-color:${statusColor}">
      ${esc(invoice.payment_status)}
    </span>
    ${paymentMode ? `<span style="font-size:12px;color:#555;margin-left:10px">Mode: <strong>${esc(paymentMode)}</strong>${paymentReference ? ` · Ref: ${esc(paymentReference)}` : ''}</span>` : ''}
  </div>

  <!-- ── Line Items ──────────────────────────────────────────────────────── -->
  <table class="items">
    <thead>
      <tr>
        <th class="text-center" style="width:28px">#</th>
        <th>Product</th>
        <th class="text-center" style="width:64px">HSN</th>
        <th class="text-center" style="width:36px">Qty</th>
        <th class="text-right" style="width:80px">Unit Price</th>
        <th class="text-right" style="width:78px">Discount</th>
        <th class="text-right" style="width:82px">Taxable</th>
        <th class="text-center" style="width:42px">GST%</th>
        <th class="text-right" style="width:74px">GST Amt</th>
        <th class="text-right" style="width:88px">Total</th>
      </tr>
    </thead>
    <tbody>${itemRows}${surchargeRow}</tbody>
  </table>

  <!-- ── Totals ─────────────────────────────────────────────────────────── -->
  <table class="totals-table totals">
    <tbody>
      <tr>
        <td style="color:#555">Amount</td>
        <td>${fmt2(subtotal)}</td>
      </tr>
      ${discountTotal > 0 ? `
      <tr>
        <td style="color:#dc2626">Total Discount</td>
        <td style="color:#dc2626">−${fmt2(discountTotal)}</td>
      </tr>` : ''}
      ${docTotals.extraCharges > 0 ? `
      <tr>
        <td style="color:#555">Extra Charges${docTotals.extraChargesGstPct > 0 ? '' : ' (no GST)'}</td>
        <td>${fmt2(docTotals.extraCharges)}</td>
      </tr>` : ''}
      <tr>
        <td style="color:#111;font-weight:600">Subtotal</td>
        <td style="font-weight:600">${fmt2(docTotals.subTotal)}</td>
      </tr>
      ${interState ? `
      <tr>
        <td style="color:#555">IGST${rateLabel(1)}</td>
        <td>${fmt2(gstTotal)}</td>
      </tr>` : `
      <tr>
        <td style="color:#555">CGST${rateLabel(0.5)}</td>
        <td>${fmt2(gstTotal / 2)}</td>
      </tr>
      <tr>
        <td style="color:#555">SGST${rateLabel(0.5)}</td>
        <td>${fmt2(gstTotal / 2)}</td>
      </tr>`}
      ${freightCharges > 0 ? `
      <tr>
        <td style="color:#555">Freight Charges</td>
        <td>${fmt(freightCharges)}</td>
      </tr>` : ''}
      ${cardSurcharge > 0 ? `
      <tr>
        <td style="color:#555">Card Charge (${esc(cardSurchargePct)}%)</td>
        <td>${fmt(cardSurcharge)}</td>
      </tr>
      <tr>
        <td style="color:#555">GST on Card Charge (18%)</td>
        <td>${fmt(surchargeGst)}</td>
      </tr>` : ''}
      <tr class="grand-total-row">
        <td>Grand Total</td>
        <td id="grandTotalCell">${fmt(grandTotal)}</td>
      </tr>
    </tbody>
  </table>

  ${terms.length > 0 ? `
  <!-- ── Terms ──────────────────────────────────────────────────────────── -->
  <div class="tail" style="margin-top:22px;page-break-inside:avoid">
    <div style="font-size:12px;font-weight:700;color:#111;margin-bottom:4px">Terms and Conditions</div>
    <ol style="padding-left:18px;font-size:11.5px;color:#444;line-height:1.5">
      ${terms.map((term) => `<li>${esc(term)}</li>`).join('')}
    </ol>
  </div>` : ''}

  <!-- ── Footer ─────────────────────────────────────────────────────────── -->
  <div class="footer tail">
    <p>Thank you for your business — Jangid Brothers Furniture</p>
    <p style="margin-top:4px">This is a computer-generated invoice and does not require a signature.</p>
  </div>
  </div>

  <script nonce="${nonce}">
    ${customerView ? customerScript : staffScript}

    // If the small copy of a product photo fails, load the original once.
    document.querySelectorAll('img[data-fallback]').forEach((img) => {
      const useOriginal = () => {
        const original = img.getAttribute('data-fallback')
        img.removeAttribute('data-fallback')
        img.removeEventListener('error', useOriginal)
        if (original) img.src = original
      }
      img.addEventListener('error', useOriginal)
      if (img.complete && img.naturalWidth === 0) useOriginal()
    })

    // On a phone the sheet is wider than the screen: shrink it to fit, like a PDF
    // viewer does (pinch to zoom in). Printing and the saved PDF are not affected.
    function fitSheet() {
      const sheet = document.querySelector('.sheet')
      if (!sheet) return
      sheet.style.zoom = ''
      const room = document.documentElement.clientWidth
      const width = sheet.offsetWidth
      if (room > 0 && width > room) sheet.style.zoom = String(room / width)
    }
    fitSheet()
    window.addEventListener('resize', fitSheet)

    if (new URLSearchParams(window.location.search).get('print') === '1') {
      window.addEventListener('load', () => window.print())
    }
  </script>
</body>
</html>`

  return { html, nonce }
}

/** Response headers for the invoice page. */
export function invoiceDocumentHeaders(nonce: string, forCustomer: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  }
  if (forCustomer) {
    // The public view runs only this page's own two scripts and can send nothing anywhere.
    headers['Content-Security-Policy'] = [
      "default-src 'none'",
      "img-src 'self' data: https:",
      "style-src 'unsafe-inline'",
      `script-src 'nonce-${nonce}'`,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
    ].join('; ')
  }
  return headers
}
