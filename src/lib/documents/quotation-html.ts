// =============================================================================
// Quotation document — the company's own format (logos either side of the
// company name, To / Q. No. / Date / Challan, terms, and the brown address bar
// at the foot) carrying the full working of every line: S NO. · PRODUCT · HSN ·
// QTY · RATE · DISCOUNT · TAXABLE · GST % · GST AMT · TOTAL, then CGST + SGST for
// a sale inside the state or IGST for a sale to another state.
//
// Pure function: data in, a complete HTML page out. Its only imports are the
// shared totals arithmetic and the GST views, so it can be rendered and checked outside the app. Every
// dynamic value is HTML-escaped.
// =============================================================================

import { computeDocumentTotals } from '../document-totals'
import { GST_VIEWS, gstInclusiveTerm, type GstView } from '../gst-view'

export interface QuotationDocItem {
  name: string | null
  description?: string | null
  sku?: string | null
  hsn?: string | null
  /** Final image source: a data URI, a same-site path or an absolute URL. */
  imageSrc?: string | null
  /** Tried once if `imageSrc` fails to load (the original, un-resized photo). */
  imageFallbackSrc?: string | null
  qty: number | null
  unit_price: number | null
  discount_pct?: number | null
  gst_pct?: number | null
}

export interface QuotationDocParty {
  name?: string | null
  address?: string | null
  city?: string | null
  state?: string | null
  pincode?: string | null
  phone?: string | null
  gst_number?: string | null
}

export interface QuotationDocCompany {
  name: string
  tagline: string
  gstin: string
  address: string
  email: string
  phone: string
  website: string
  /** Opens the showroom in a maps app when the address in the footer is clicked. */
  mapUrl?: string
  /** Left logo (product brand) and right logo (company). Empty string hides it. */
  brandLogoSrc: string
  companyLogoSrc: string
}

export interface QuotationDocInput {
  quoteNo: string
  /** YYYY-MM-DD */
  date: string
  party: QuotationDocParty | null
  items: QuotationDocItem[]
  freight: number
  /** Packing / loading / installation and the like, shown before the Sub Total. */
  extraCharges?: number | null
  /** GST rate on the extra charges; 0 or empty = no GST on them. */
  extraChargesGstPct?: number | null
  notes?: string | null
  terms: string[]
  company: QuotationDocCompany
  /**
   * included — GST amounts are worked out and the last line is the Grand Total.
   * extra    — GST shown as "EXTRA" and the last line is the pre-GST Sub Total.
   */
  gstMode: GstView
  /**
   * intra — buyer in the seller's own state: CGST + SGST, half the rate each.
   * inter — buyer in another state: IGST at the full rate.
   */
  taxType?: 'intra' | 'inter'
  /** True when the buyer's state was not on record and `taxType` is an assumption. */
  taxTypeAssumed?: boolean
  /** Open the browser's print dialog as soon as the page has loaded. */
  autoPrint?: boolean
  /** Shown inside the quotation page's preview: the sheet alone, without the toolbar. */
  preview?: boolean
  /** Content-Security-Policy nonce for the page's one inline script. */
  nonce?: string
  /**
   * Set when the page is the customer's own view (opened from a shared link):
   * the toolbar offers only "Download PDF" and "Print", and the page describes
   * itself so that WhatsApp shows a preview card for the link.
   */
  customerView?: {
    /** Page that hands over the PDF file. */
    pdfHref: string
    /** Full address of this page, and of the picture for the preview card. */
    pageUrl: string
    imageUrl: string
  }
}

export const DEFAULT_QUOTATION_COMPANY: QuotationDocCompany = {
  name: 'Jangid Brothers Pvt. Ltd.',
  tagline: 'A Symbol Of Quality Furniture',
  gstin: '08AAACJ3998B1ZI',
  address: '52 Saraswati Marg, Opp. M.B. College Ground, Udaipur, Rajasthan 313001',
  email: 'orders.jbpl@gmail.com',
  phone: '9785640409',
  website: 'www.jangidbrothers.co.in',
  brandLogoSrc: '/brand/feather-touch-logo.png',
  companyLogoSrc: '/brand/jangid-logo.png',
}

export const DEFAULT_QUOTATION_TERMS: string[] = [
  'GST Extra. 18%',
  'Delivery: Within 15 working days from the date of PO.',
  'Validity: The above prices are valid upto a period of 30 days from the date of quotation.',
  'Payment: 50% Adv & 50% before delivery.',
  'Freight: FOR at site.',
]

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Only http(s), same-site paths and inline images may be used as an image source. */
function safeImageSrc(src: string | null | undefined): string | null {
  if (!src) return null
  const trimmed = src.trim()
  if (/^(https?:\/\/|\/(?!\/)|data:image\/(png|jpe?g|webp|gif|avif);base64,)/i.test(trimmed)) return trimmed
  return null
}

/** Only an http(s) address may be used as a link. */
function safeLink(url: string | null | undefined): string | null {
  const trimmed = (url ?? '').trim()
  return /^https?:\/\/[^\s"'<>]+$/i.test(trimmed) ? trimmed : null
}

/** A Google Maps search for the showroom: opens the maps app on a phone. */
export function mapSearchUrl(place: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
}

/** Indian digit grouping; paise only when the amount has them (6,750 · 45,500.50). */
function money(value: number): string {
  const rounded = Math.round(value * 100) / 100
  const decimals = Number.isInteger(rounded) ? 0 : 2
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(rounded)
}

const pct = (value: number) => String(Math.round(value * 100) / 100)

function formatDate(day: string): string {
  const [y, m, d] = day.slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : day
}

export interface QuotationTotals {
  /** Sum of qty × rate, before any discount. */
  gross: number
  /** Total discount given across the lines. */
  discount: number
  /** Sum of line prices after discount, before GST. */
  total: number
  /** Packing / loading / installation and the like, before GST. */
  extraCharges: number
  extraChargesGstPct: number
  /** total + extraCharges: everything before GST and freight. */
  taxable: number
  /** GST on the items and, when a rate is set for them, on the extra charges. */
  gst: number
  freight: number
  /** taxable + freight (the last line when GST is shown as EXTRA) */
  subTotal: number
  /** taxable + gst + freight */
  grandTotal: number
  /** The single GST rate when everything that is taxed shares it, otherwise null. */
  uniformGstPct: number | null
}

export function computeQuotationTotals(
  items: QuotationDocItem[],
  freight: number,
  extra: { amount?: number | null; gstPct?: number | null } = {},
): QuotationTotals {
  const totals = computeDocumentTotals({
    items,
    freight,
    extraCharges: extra.amount,
    extraChargesGstPct: extra.gstPct,
  })
  return {
    gross: totals.gross,
    discount: totals.discount,
    total: totals.itemsTaxable,
    extraCharges: totals.extraCharges,
    extraChargesGstPct: totals.extraChargesGstPct,
    taxable: totals.subTotal,
    gst: totals.gst,
    freight: totals.freight,
    subTotal: totals.subTotal + totals.freight,
    grandTotal: totals.grandTotal,
    uniformGstPct: totals.uniformGstPct,
  }
}

export function renderQuotationHtml(input: QuotationDocInput): string {
  const { company, party } = input
  const totals = computeQuotationTotals(input.items, input.freight, {
    amount: input.extraCharges,
    gstPct: input.extraChargesGstPct,
  })
  const extra = input.gstMode === 'extra'
  // Inclusive: every price is printed with its GST already in it, so the lines
  // still add up to the same Grand Total as when the GST is shown separately.
  const inclusive = input.gstMode === 'inclusive'
  const withGst = (amount: number, gstPct: number) => (inclusive ? amount * (1 + gstPct / 100) : amount)
  const interState = input.taxType === 'inter'
  const fullRate = totals.uniformGstPct !== null ? ` ${pct(totals.uniformGstPct)}%` : ''
  const halfRate = totals.uniformGstPct !== null ? ` ${pct(totals.uniformGstPct / 2)}%` : ''

  const rows = input.items
    .map((item, index) => {
      const qty = item.qty ?? 0
      const rate = item.unit_price ?? 0
      const discountPct = item.discount_pct ?? 0
      const gstPct = item.gst_pct ?? 0
      const base = qty * rate
      const discount = base * (discountPct / 100)
      const taxable = base - discount
      const gstAmount = taxable * (gstPct / 100)
      const image = safeImageSrc(item.imageSrc)
      const fallback = safeImageSrc(item.imageFallbackSrc)
      return `
        <tr>
          <td class="c-sno">${index + 1}.</td>
          <td class="c-product">
            <div class="product">
              ${
                image
                  ? `<img class="product-img" src="${escapeHtml(image)}"${fallback && fallback !== image ? ` data-fallback="${escapeHtml(fallback)}"` : ''} alt="" />`
                  : ''
              }
              <div class="product-text">
                <div class="product-name">${escapeHtml(item.name ?? '—')}</div>
                ${item.description ? `<div class="product-desc">${escapeHtml(item.description)}</div>` : ''}
                ${item.sku ? `<div class="product-sku">${escapeHtml(item.sku)}</div>` : ''}
              </div>
            </div>
          </td>
          <td class="c-hsn">${item.hsn ? escapeHtml(item.hsn) : '—'}</td>
          <td class="c-qty">${escapeHtml(String(qty).padStart(2, '0'))}</td>
          <td class="c-num">${money(withGst(rate, gstPct))}</td>
          <td class="c-num">${discount > 0 ? `${money(withGst(discount, gstPct))}<div class="less">(${pct(discountPct)}%)</div>` : '—'}</td>
          <td class="c-num">${money(taxable)}</td>
          <td class="c-pct">${pct(gstPct)}%</td>
          <td class="c-num">${extra ? 'Extra' : inclusive && gstAmount > 0 ? 'Inclusive' : money(gstAmount)}</td>
          <td class="c-num c-total">${money(extra ? taxable : taxable + gstAmount)}</td>
        </tr>`
    })
    .join('')

  const partyLines = party
    ? [
        party.name,
        party.address,
        [party.city, party.state, party.pincode].filter(Boolean).join(', '),
        party.phone ? `Ph: ${party.phone}` : null,
        party.gst_number ? `GSTIN: ${party.gst_number}` : null,
      ].filter((line): line is string => Boolean(line && line.trim()))
    : []

  // The terms are printed as written; only an inclusive quotation cannot say "GST Extra".
  const terms = input.terms
    .map((term) => (inclusive ? gstInclusiveTerm(term) : term).trim())
    .filter(Boolean)

  const taxValue = (amount: number) => (extra ? 'EXTRA' : inclusive && amount > 0 ? 'INCLUSIVE' : money(amount))
  const taxRows = interState
    ? `<tr><td>IGST${fullRate}</td><td>${taxValue(totals.gst)}</td></tr>`
    : `<tr><td>CGST${halfRate}</td><td>${taxValue(totals.gst / 2)}</td></tr>
        <tr><td>SGST${halfRate}</td><td>${taxValue(totals.gst / 2)}</td></tr>`

  const extraCharges = withGst(totals.extraCharges, totals.extraChargesGstPct)
  const itemsTotal = inclusive ? totals.grandTotal - totals.freight - extraCharges : totals.total
  const gross = inclusive
    ? input.items.reduce((sum, item) => sum + withGst((item.qty ?? 0) * (item.unit_price ?? 0), item.gst_pct ?? 0), 0)
    : totals.gross

  const totalsRows = `
        ${
          totals.discount > 0
            ? `<tr><td>Amount</td><td>${money(gross)}</td></tr>
        <tr><td>Discount</td><td>- ${money(gross - itemsTotal)}</td></tr>`
            : ''
        }
        <tr><td>Total</td><td>${money(itemsTotal)}</td></tr>
        ${
          totals.extraCharges > 0
            ? `<tr><td>Extra Charges${!extra && totals.extraChargesGstPct === 0 ? ' <span class="aside">(no GST)</span>' : ''}</td><td>${money(extraCharges)}</td></tr>
        ${extra ? '' : `<tr class="sub"><td>Sub Total</td><td>${money(itemsTotal + extraCharges)}</td></tr>`}`
            : ''
        }
        ${taxRows}
        ${totals.freight > 0 ? `<tr><td>Freight</td><td>${money(totals.freight)}</td></tr>` : ''}
        <tr class="final"><td>${extra ? 'Sub Total' : 'Grand Total'}</td><td>${money(extra ? totals.subTotal : totals.grandTotal)}</td></tr>`

  // Toolbar links keep the other choice as it is.
  const link = (gst: GstView, tax: 'intra' | 'inter') =>
    `?gst=${gst}&amp;tax=${tax === 'inter' ? 'igst' : 'cgst-sgst'}`
  const currentTax = interState ? 'inter' : 'intra'

  // Links in the footer work in the saved PDF as well as on screen.
  const mapUrl = safeLink(company.mapUrl) ?? (company.address ? mapSearchUrl(`${company.name}, ${company.address}`) : null)
  const websiteUrl = safeLink(/^https?:\/\//i.test(company.website) ? company.website : `https://${company.website}`)

  const brandLogo = safeImageSrc(company.brandLogoSrc)
  const companyLogo = safeImageSrc(company.companyLogoSrc)
  const title = `Quotation ${input.quoteNo}${party?.name ? ` - ${party.name}` : ''}`

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>${escapeHtml(title)}</title>${
    input.customerView
      ? `
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${escapeHtml(company.name)}" />
  <meta property="og:title" content="${escapeHtml(`Quotation ${input.quoteNo} | ${company.name}`)}" />
  <meta property="og:description" content="Tap to open your quotation" />
  <meta property="og:url" content="${escapeHtml(input.customerView.pageUrl)}" />
  <meta property="og:image" content="${escapeHtml(input.customerView.imageUrl)}" />
  <meta name="twitter:card" content="summary" />`
      : ''
  }
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root { --brand: #9c4a1a; --ink: #111; --rule: #c9c9c9; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: 'Montserrat', 'Segoe UI', Helvetica, Arial, sans-serif;
      color: var(--ink); background: #e9e9ec; font-size: 12.5px; line-height: 1.35;
    }

    .toolbar {
      position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 8px;
      align-items: center; justify-content: center; padding: 10px 12px;
      background: #1f1f23; color: #fff; font-size: 13px;
    }
    .toolbar a, .toolbar button {
      font: inherit; font-weight: 600; color: #fff; background: #3a3a41; border: 0;
      border-radius: 8px; padding: 7px 14px; cursor: pointer; text-decoration: none;
    }
    .toolbar .views { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; background: #3a3a41; border-radius: 10px; }
    .toolbar .views a.on { background: #fff; color: #1f1f23; }
    .toolbar .primary { background: var(--brand); }
    .toolbar .hint { color: #b9b9c2; font-weight: 400; }

    .sheet {
      position: relative; width: 210mm; min-height: calc(297mm - 1px); margin: 14px auto;
      background: #fff; display: flex; flex-direction: column;
      padding: 9mm 12mm 0 11mm; box-shadow: 0 2px 18px rgba(0,0,0,.18);
    }
    /* thin frame along the top and left, with the brown tab on the left edge */
    .sheet::before {
      content: ''; position: absolute; top: 6.5mm; left: 4mm; right: 0; bottom: 0;
      border-top: 1px solid #222; border-left: 1px solid #222; pointer-events: none;
    }
    .tab {
      position: absolute; left: 0; top: 14mm; width: 7.5mm; height: 38mm;
      background: var(--brand); border-radius: 0 7mm 7mm 0;
    }

    .doc-title { text-align: center; font-weight: 700; font-size: 15px; letter-spacing: .3px; margin-top: 2mm; }

    .head { display: grid; grid-template-columns: 38mm 1fr 38mm; align-items: center; gap: 4mm; margin-top: 5mm; }
    .head .logo { display: flex; align-items: center; justify-content: center; height: 28mm; }
    .head .logo img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .head .names { text-align: center; }
    .company-name { font-size: 25px; font-weight: 700; letter-spacing: -.2px; line-height: 1.15; }
    .company-tagline { font-size: 14.5px; margin-top: 1mm; }
    .company-gstin { font-size: 9.5px; margin-top: 1.5mm; }

    .meta { display: flex; justify-content: space-between; gap: 10mm; margin-top: 14mm; }
    .to-label { font-size: 17px; font-weight: 700; margin-bottom: 1.5mm; }
    .to-lines { font-size: 13.5px; font-weight: 700; line-height: 1.3; max-width: 95mm; overflow-wrap: anywhere; }
    .to-lines .sub { font-weight: 500; font-size: 12px; }
    .ref { font-size: 14.5px; min-width: 62mm; }
    .ref div { display: flex; line-height: 1.45; }
    .ref b { font-weight: 700; width: 21mm; flex: none; }
    .ref i { font-style: normal; font-weight: 700; margin-right: 1.5mm; }

    /* Ten columns on A4: the table runs a little wider than the text above it, and
       figures use a compact face so amounts up to 99,99,999.99 fit on one line. */
    table.items { width: calc(100% + 6mm); margin: 11mm -4mm 0 -2mm; border-collapse: collapse; table-layout: fixed; }
    table.items thead th {
      font-size: 9px; font-weight: 700; letter-spacing: .2px; text-align: right; white-space: normal; line-height: 1.15; overflow-wrap: normal;
      padding: 0 1.2mm 2.5mm; border-bottom: 1.5px solid var(--brand); vertical-align: bottom;
    }
    table.items tbody td {
      padding: 3mm 1.2mm; vertical-align: top; border-bottom: 1px solid var(--rule);
      font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; text-align: right;
      font-variant-numeric: tabular-nums; white-space: nowrap;
    }
    table.items tr { break-inside: avoid; page-break-inside: avoid; }
    table.items thead { display: table-header-group; }
    table.items th.c-sno, table.items td.c-sno { width: 12mm; text-align: left; padding-left: 2.5mm; }
    table.items th.c-product, table.items td.c-product { text-align: left; white-space: normal; }
    table.items td.c-product { font-family: inherit; }
    table.items th.c-hsn, table.items td.c-hsn { width: 14.5mm; text-align: center; }
    table.items th.c-qty, table.items td.c-qty { width: 9mm; text-align: center; }
    table.items th.c-rate { width: 19mm; }
    table.items th.c-disc { width: 19mm; }
    table.items th.c-taxable { width: 19.5mm; }
    table.items th.c-pct, table.items td.c-pct { width: 10.5mm; text-align: center; }
    table.items th.c-gst { width: 19mm; }
    table.items th.c-total { width: 21mm; }
    table.items td.c-total { font-weight: 700; }
    .less { font-size: 9px; color: #666; margin-top: .6mm; }
    .product { display: flex; align-items: flex-start; gap: 2.2mm; }
    .product-text { flex: 1; min-width: 0; }
    .product-name { font-size: 11.5px; font-weight: 600; letter-spacing: .2px; overflow-wrap: anywhere; }
    .product-desc { font-size: 10px; margin-top: .6mm; white-space: pre-line; overflow-wrap: anywhere; }
    .product-sku { font-size: 8.5px; color: #666; margin-top: .8mm; font-family: ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
    .product-img { width: 15mm; height: 17mm; object-fit: contain; flex: none; }

    table.totals { margin: 9mm 5mm 0 auto; border-collapse: collapse; font-size: 13.5px; }
    table.totals td { padding: 1.3mm 0; letter-spacing: .4px; }
    table.totals td:first-child { padding-right: 16mm; }
    table.totals td:last-child { text-align: right; min-width: 24mm; }
    table.totals tr.final td { font-weight: 700; padding-top: 4.5mm; }
    table.totals tr.sub td { font-weight: 600; border-top: 1px solid var(--rule); }
    table.totals .aside { font-size: 10.5px; color: #555; letter-spacing: 0; }
    table.totals { break-inside: avoid; page-break-inside: avoid; }

    .spacer { flex: 1; min-height: 4mm; }

    .tail { break-inside: avoid; page-break-inside: avoid; }
    .note { margin: 0 2mm 5mm; font-size: 12px; white-space: pre-line; overflow-wrap: anywhere; }
    .note b { font-weight: 700; }
    .terms { margin: 0 2mm; }
    .terms h3 { font-size: 13.5px; font-weight: 700; margin-bottom: 1.5mm; }
    .terms ol { list-style: none; padding-left: 4mm; font-size: 12px; line-height: 1.38; max-width: 125mm; }
    .terms li { display: flex; gap: .8mm; }
    .terms li span:first-child { flex: none; }

    .footer {
      margin: 6mm 5mm 0 2mm; background: var(--brand); color: #fff; border-radius: 9mm 9mm 0 0;
      padding: 2.2mm 8mm 2.6mm; font-size: 11.5px; text-align: center;
    }
    .footer .row { display: flex; flex-wrap: wrap; justify-content: space-around; gap: 1mm 8mm; margin-top: .6mm; }
    .footer a { color: inherit; text-decoration: none; }
    .footer svg { width: 3.4mm; height: 3.4mm; vertical-align: -0.6mm; margin-right: 1.6mm; fill: none; stroke: #fff; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

    /* A small top margin on every printed page keeps continuation pages off the paper edge. */
    @page { size: A4; margin: 7mm 0 0 0; }
    @media print {
      body { background: #fff; }
      .toolbar { display: none !important; }
      .sheet { margin: 0; box-shadow: none; width: 210mm; padding-top: 2mm; min-height: calc(290mm - 1px); zoom: 1 !important; }
      .sheet::before { top: 0; }
      .tab { top: 7mm; }
    }
    @media screen and (max-width: 820px) {
      /* keep the true A4 layout on phones: the page's script shrinks the whole sheet to the screen */
      body { overflow-x: auto; }
      .sheet { margin: 8px; }
    }
  </style>
</head>
<body>
  ${
    input.preview
      ? ''
      : input.customerView
      ? `<div class="toolbar">
    <a class="primary" href="${escapeHtml(input.customerView.pdfHref)}">Download PDF</a>
    <button type="button" id="print-button">Print</button>
  </div>`
      : `<div class="toolbar">
    <button type="button" class="primary" id="print-button">Print / Save as PDF</button>
    <span class="views">${GST_VIEWS.map(
        (view) =>
          `<a href="${link(view.value, currentTax)}"${view.value === input.gstMode ? ' class="on" aria-current="true"' : ''}>${view.toolbar}</a>`,
      ).join('')}</span>
    <a href="${link(input.gstMode, interState ? 'intra' : 'inter')}">${interState ? 'Switch to CGST + SGST' : 'Switch to IGST'}</a>
    ${input.taxTypeAssumed ? '<span class="hint">Customer state not on record — assumed same state.</span>' : ''}
    <span class="hint">In the print dialog choose A4 and turn on “Background graphics”.</span>
  </div>`
  }

  <div class="sheet">
    <div class="tab"></div>

    <div class="doc-title">QUOTATION</div>

    <div class="head">
      <div class="logo">${brandLogo ? `<img src="${escapeHtml(brandLogo)}" alt="" />` : ''}</div>
      <div class="names">
        <div class="company-name">${escapeHtml(company.name)}</div>
        ${company.tagline ? `<div class="company-tagline">${escapeHtml(company.tagline)}</div>` : ''}
        ${company.gstin ? `<div class="company-gstin">GSTIN: ${escapeHtml(company.gstin)}</div>` : ''}
      </div>
      <div class="logo">${companyLogo ? `<img src="${escapeHtml(companyLogo)}" alt="" />` : ''}</div>
    </div>

    <div class="meta">
      <div>
        <div class="to-label">To:</div>
        <div class="to-lines">
          ${
            partyLines.length
              ? partyLines
                  .map((line, index) => `<div${index > 2 ? ' class="sub"' : ''}>${escapeHtml(line)}</div>`)
                  .join('')
              : '<div>&nbsp;</div>'
          }
        </div>
      </div>
      <div class="ref">
        <div><b>Q. No.</b><i>:</i><span>${escapeHtml(input.quoteNo)}</span></div>
        <div><b>Date</b><i>:</i><span>${escapeHtml(formatDate(input.date))}</span></div>
        <div><b>Challan:</b></div>
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th class="c-sno">S NO.</th>
          <th class="c-product">PRODUCT</th>
          <th class="c-hsn">HSN</th>
          <th class="c-qty">QTY</th>
          <th class="c-rate">RATE</th>
          <th class="c-disc">DISCOUNT</th>
          <th class="c-taxable">TAXABLE</th>
          <th class="c-pct">GST %</th>
          <th class="c-gst">GST AMT</th>
          <th class="c-total">TOTAL</th>
        </tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="10" style="text-align:center;color:#888;padding:8mm">No items</td></tr>'}</tbody>
    </table>

    <table class="totals"><tbody>${totalsRows}</tbody></table>

    <div class="spacer"></div>

    <div class="tail">
      ${input.notes && input.notes.trim() ? `<div class="note"><b>Note:</b> ${escapeHtml(input.notes.trim())}</div>` : ''}
      ${
        terms.length
          ? `<div class="terms">
        <h3>Term and Conditions:</h3>
        <ol>${terms.map((term, index) => `<li><span>${index + 1}.</span><span>${escapeHtml(term)}</span></li>`).join('')}</ol>
      </div>`
          : ''
      }

      <div class="footer">
        ${
          company.address
            ? `<div>${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" title="Open in Google Maps">` : ''}<svg viewBox="0 0 24 24"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>${escapeHtml(company.address)}${mapUrl ? '</a>' : ''}</div>`
            : ''
        }
        <div class="row">
          ${company.email ? `<span><a href="mailto:${escapeHtml(company.email)}"><svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>${escapeHtml(company.email)}</a></span>` : ''}
          ${company.phone ? `<span><a href="tel:${escapeHtml(company.phone.replace(/[^0-9+]/g, ''))}"><svg viewBox="0 0 24 24"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>${escapeHtml(company.phone)}</a></span>` : ''}
          ${company.website ? `<span>${websiteUrl ? `<a href="${escapeHtml(websiteUrl)}" target="_blank" rel="noopener noreferrer">` : ''}<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 0 20 15.3 15.3 0 0 1 0-20Z"/></svg>${escapeHtml(company.website)}${websiteUrl ? '</a>' : ''}</span>` : ''}
        </div>
      </div>
    </div>
  </div>
  <script${input.nonce ? ` nonce="${escapeHtml(input.nonce)}"` : ''}>
    ${input.preview ? '' : "document.getElementById('print-button').addEventListener('click', function () { window.print() })"}
    // On a phone the A4 sheet is wider than the screen: shrink it to fit, like a PDF
    // viewer does (pinch to zoom in). Printing and the saved PDF are not affected.
    function fitSheet() {
      var sheet = document.querySelector('.sheet')
      if (!sheet) return
      sheet.style.zoom = ''
      var room = document.documentElement.clientWidth - 16
      var width = sheet.offsetWidth
      if (room > 0 && width > room) sheet.style.zoom = String(room / width)
    }
    fitSheet()
    window.addEventListener('resize', fitSheet)
    // Fonts load after the first measure on some phones; measure again once they are in.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSheet)
    window.addEventListener('load', fitSheet)
    // If the small copy of a product photo fails, load the original once.
    Array.prototype.forEach.call(document.querySelectorAll('img[data-fallback]'), function (img) {
      function useOriginal() {
        var original = img.getAttribute('data-fallback')
        img.removeAttribute('data-fallback')
        img.removeEventListener('error', useOriginal)
        if (original) img.src = original
      }
      img.addEventListener('error', useOriginal)
      if (img.complete && img.naturalWidth === 0) useOriginal()
    })
    ${input.autoPrint ? "window.addEventListener('load', function () { setTimeout(function () { window.print() }, 400) })" : ''}
  </script>
</body>
</html>`
}
