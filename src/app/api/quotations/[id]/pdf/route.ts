import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  DEFAULT_QUOTATION_COMPANY,
  DEFAULT_QUOTATION_TERMS,
  renderQuotationHtml,
  type QuotationDocCompany,
  type QuotationDocParty,
} from '@/lib/documents/quotation-html'
import { quotationLabel } from '@/lib/quotation'
import { toISTDate } from '@/lib/utils/dates'
import { prefetchItemImages } from '@/lib/utils/fetch-image'
import { getRequestUser } from '@/lib/server/context'

type Row = Record<string, any>

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** Terms are stored one per line (or as a list); leading "1." style numbering is dropped. */
function parseTerms(value: unknown): string[] {
  const lines = Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(/\r?\n/) : []
  return lines.map((line) => line.replace(/^\s*\d+\s*[.)]\s*/, '').trim()).filter(Boolean)
}

function shorten(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()

  const {
    data: { user },
  } = await getRequestUser()
  if (!user) return new NextResponse('Unauthorized', { status: 401 })

  // Row Level Security decides whether this user may see the quotation.
  const [{ data: quotation, error }, { data: settingsRow }] = await Promise.all([
    supabase
      .from('quotations')
      .select(
        `*,
        items:quotation_items(*, product:products(id, description)),
        lead:leads(id, name, phone, city, state, address),
        customer:customers(id, name, phone, address, city, state, gst_number, pincode)`,
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.from('business_settings').select('value').eq('key', 'company').maybeSingle(),
  ])

  if (error || !quotation) return new NextResponse('Not found', { status: 404 })

  const q = quotation as Row
  const settings = ((settingsRow as Row | null)?.value ?? {}) as Row

  const company: QuotationDocCompany = {
    name: text(settings.quotation_company_name) || DEFAULT_QUOTATION_COMPANY.name,
    tagline: text(settings.quotation_tagline) || DEFAULT_QUOTATION_COMPANY.tagline,
    gstin: text(settings.gst_number) || DEFAULT_QUOTATION_COMPANY.gstin,
    address: text(settings.address).replace(/\s*\n\s*/g, ', ') || DEFAULT_QUOTATION_COMPANY.address,
    email: text(settings.email) || DEFAULT_QUOTATION_COMPANY.email,
    phone: text(settings.phone) || DEFAULT_QUOTATION_COMPANY.phone,
    website: text(settings.website) || DEFAULT_QUOTATION_COMPANY.website,
    brandLogoSrc: DEFAULT_QUOTATION_COMPANY.brandLogoSrc,
    companyLogoSrc: text(settings.logo_url) || DEFAULT_QUOTATION_COMPANY.companyLogoSrc,
  }

  const terms = parseTerms(settings.quotation_terms)

  // An address block saved on the quotation wins over the live customer / lead record.
  const billedTo = (q.billed_to ?? null) as QuotationDocParty | null
  const party: QuotationDocParty | null = text(billedTo?.name) ? billedTo : (q.customer ?? q.lead ?? null)

  // Keep the order the items were entered in (Array.prototype.sort is stable).
  const items = ((q.items ?? []) as Row[]).slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))

  // Product photos are embedded so they print reliably from any device.
  const imageCache = await prefetchItemImages(items)

  const url = new URL(request.url)
  const gstMode =
    url.searchParams.get('gst') === 'included'
      ? 'included'
      : url.searchParams.get('gst') === 'extra'
        ? 'extra'
        : text(settings.quotation_gst_mode) === 'included'
          ? 'included'
          : 'extra'

  const nonce = randomBytes(16).toString('base64')

  const html = renderQuotationHtml({
    quoteNo: quotationLabel(q as { id: string; quote_no?: string | null }),
    date: toISTDate(q.created_at),
    party,
    items: items.map((item) => ({
      name: item.name,
      description: shorten(text(item.custom_description) || text(item.product?.description), 180) || null,
      imageSrc: item.image_url ? (imageCache.get(item.image_url) ?? item.image_url) : null,
      qty: item.qty,
      unit_price: item.unit_price,
      discount_pct: item.discount_pct,
      gst_pct: item.gst_pct,
    })),
    freight: Number(q.freight_charges ?? 0),
    notes: q.notes,
    terms: terms.length > 0 ? terms : DEFAULT_QUOTATION_TERMS,
    company,
    gstMode,
    autoPrint: url.searchParams.get('print') === '1',
    nonce,
  })

  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      // Customer-entered text is escaped in the document; this is the second line of defence.
      'Content-Security-Policy': [
        "default-src 'none'",
        "img-src 'self' data: https:",
        "style-src 'unsafe-inline' https://fonts.googleapis.com",
        'font-src https://fonts.gstatic.com',
        `script-src 'nonce-${nonce}'`,
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'self'",
      ].join('; '),
    },
  })
}
