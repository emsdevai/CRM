// =============================================================================
// Builds the printable quotation. Used by the staff route (/api/quotations/…/pdf,
// with the signed-in user's own access) and by the customer's share link (/q/…).
// =============================================================================
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_QUOTATION_COMPANY,
  DEFAULT_QUOTATION_TERMS,
  renderQuotationHtml,
  type QuotationDocCompany,
  type QuotationDocParty,
} from "@/lib/documents/quotation-html";
import { quotationDay, quotationLabel } from "@/lib/quotation";
import { documentImage } from "@/lib/utils/document-image";
import { resolveGstSupply } from "@/lib/gst";
import { normalizeTaxType, parseTerms } from "@/lib/document-totals";

type Row = Record<string, any>;

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

function shorten(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

export interface QuotationDocument {
  html: string;
  nonce: string;
}

/**
 * Null when the quotation does not exist or `supabase` may not read it.
 * `searchParams` carries the view options (?gst=, ?tax=, ?print=1).
 * `customerView` is given by the customer's share link only (see quotation-html).
 */
export async function renderQuotationDocument(
  supabase: SupabaseClient<any, any, any>,
  id: string,
  searchParams: URLSearchParams,
  customerView?: { pdfHref: string; pageUrl: string; imageUrl: string },
): Promise<QuotationDocument | null> {
  // Row Level Security decides whether this user may see the quotation.
  const [{ data: quotation, error }, { data: settingsRow }] = await Promise.all(
    [
      supabase
        .from("quotations")
        .select(
          `*,
        items:quotation_items(*, product:products(id, description, hsn_code)),
        lead:leads(id, name, phone, city, state, address),
        customer:customers(id, name, phone, address, city, state, gst_number, pincode)`,
        )
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("business_settings")
        .select("value")
        .eq("key", "company")
        .maybeSingle(),
    ],
  );

  if (error || !quotation) return null;

  const q = quotation as Row;
  const settings = ((settingsRow as Row | null)?.value ?? {}) as Row;

  const company: QuotationDocCompany = {
    name:
      text(settings.quotation_company_name) || DEFAULT_QUOTATION_COMPANY.name,
    tagline:
      text(settings.quotation_tagline) || DEFAULT_QUOTATION_COMPANY.tagline,
    gstin: text(settings.gst_number) || DEFAULT_QUOTATION_COMPANY.gstin,
    address:
      text(settings.address).replace(/\s*\n\s*/g, ", ") ||
      DEFAULT_QUOTATION_COMPANY.address,
    email: text(settings.email) || DEFAULT_QUOTATION_COMPANY.email,
    phone: text(settings.phone) || DEFAULT_QUOTATION_COMPANY.phone,
    website: text(settings.website) || DEFAULT_QUOTATION_COMPANY.website,
    mapUrl: text(settings.map_url) || undefined,
    brandLogoSrc: DEFAULT_QUOTATION_COMPANY.brandLogoSrc,
    companyLogoSrc:
      text(settings.logo_url) || DEFAULT_QUOTATION_COMPANY.companyLogoSrc,
  };

  // Terms typed for this quotation win over the company's standard terms.
  const ownTerms = parseTerms(q.terms);
  const terms = ownTerms.length > 0 ? ownTerms : parseTerms(settings.quotation_terms);

  // An address block saved on the quotation wins over the live customer / lead record.
  const billedTo = (q.billed_to ?? null) as QuotationDocParty | null;
  const party: QuotationDocParty | null = text(billedTo?.name)
    ? billedTo
    : (q.customer ?? q.lead ?? null);

  // Keep the order the items were entered in (Array.prototype.sort is stable).
  const items = ((q.items ?? []) as Row[])
    .slice()
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const url = { searchParams };

  // GST amounts are worked out by default; "?gst=extra" (or the company setting)
  // shows them as EXTRA, the way the company's hand-made quotations do.
  const gstParam = url.searchParams.get("gst");
  const gstMode =
    gstParam === "extra" || gstParam === "included"
      ? gstParam
      : text(settings.quotation_gst_mode) === "extra"
        ? "extra"
        : "included";

  // CGST + SGST inside the company's own state, IGST to any other state. The
  // buyer's state comes from their GSTIN, else from the state in their address.
  // "?tax=igst" / "?tax=cgst-sgst" overrides it for this view.
  const supply = resolveGstSupply({
    sellerGstin: company.gstin,
    buyerGstin: text(party?.gst_number) || text(q.customer?.gst_number),
    buyerState:
      text(party?.state) || text(q.customer?.state) || text(q.lead?.state),
  });
  // The GST type chosen on the quotation comes first, then the customer's state.
  const chosenTaxType = normalizeTaxType(q.tax_type);
  const taxParam = url.searchParams.get("tax");
  const taxType =
    taxParam === "igst"
      ? "inter"
      : taxParam === "cgst-sgst"
        ? "intra"
        : (chosenTaxType ?? supply.type);

  const nonce = randomBytes(16).toString("base64");

  const html = renderQuotationHtml({
    quoteNo: quotationLabel(q as { id: string; quote_no?: string | null }),
    date: quotationDay(q as { quotation_date?: string | null; created_at: string }),
    party,
    items: items.map((item) => {
      // A small cached copy of the photo: the page no longer waits for full-size files.
      const image = documentImage(item.image_url);
      return {
        name: item.name,
        // What was typed on the line wins (even if cleared); else the product's own.
        description:
          shorten(
            typeof item.custom_description === "string"
              ? text(item.custom_description)
              : text(item.product?.description),
            400,
          ) || null,
        sku: text(item.sku) || null,
        hsn: text(item.product?.hsn_code) || text(item.hsn_code) || null,
        imageSrc: image?.src ?? null,
        imageFallbackSrc: image?.fallback ?? null,
        qty: item.qty,
        unit_price: item.unit_price,
        discount_pct: item.discount_pct,
        gst_pct: item.gst_pct,
      };
    }),
    freight: Number(q.freight_charges ?? 0),
    extraCharges: Number(q.extra_charges ?? 0),
    extraChargesGstPct: Number(q.extra_charges_gst_pct ?? 0),
    notes: q.notes,
    terms: terms.length > 0 ? terms : DEFAULT_QUOTATION_TERMS,
    company,
    gstMode,
    taxType,
    taxTypeAssumed:
      !supply.known &&
      !chosenTaxType &&
      taxParam !== "igst" &&
      taxParam !== "cgst-sgst",
    autoPrint: url.searchParams.get("print") === "1",
    nonce,
    customerView,
  });

  return { html, nonce };
}

/** Response headers for the document. Customer-entered text is escaped in the
 *  page; the content policy is the second line of defence. */
export function quotationDocumentHeaders(nonce: string): Record<string, string> {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy": [
      "default-src 'none'",
      "img-src 'self' data: https:",
      "style-src 'unsafe-inline' https://fonts.googleapis.com",
      "font-src https://fonts.gstatic.com",
      `script-src 'nonce-${nonce}'`,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
    ].join("; "),
  };
}
