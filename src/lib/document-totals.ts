// Totals for a quotation or an invoice. Import-free so the same arithmetic runs in
// the browser forms, the server actions, the printed documents and the tests.
//
//   Amount        qty × rate, before discount
//   Discount
//   Extra Charges packing / loading / installation …   (optional)
//   Sub Total     value before GST
//   GST           on the items, and on the extra charges when a rate is set for them
//   Freight       (optional, no GST)
//   Grand Total

export interface TotalsLine {
  qty: number | null
  unit_price: number | null
  discount_pct?: number | null
  gst_pct?: number | null
}

export interface DocumentTotalsInput {
  items: TotalsLine[]
  extraCharges?: number | null
  /** GST rate on the extra charges; 0 or empty = no GST on them. */
  extraChargesGstPct?: number | null
  freight?: number | null
}

export interface DocumentTotals {
  /** Sum of qty × rate, before any discount. */
  gross: number
  discount: number
  /** Items after discount, before GST. */
  itemsTaxable: number
  itemsGst: number
  extraCharges: number
  extraChargesGstPct: number
  extraChargesGst: number
  /** itemsTaxable + extraCharges */
  subTotal: number
  /** itemsGst + extraChargesGst */
  gst: number
  freight: number
  /** subTotal + gst + freight */
  grandTotal: number
  /** The single GST rate when everything that is taxed shares it, otherwise null. */
  uniformGstPct: number | null
}

const amount = (value: number | null | undefined): number => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function computeDocumentTotals(input: DocumentTotalsInput): DocumentTotals {
  let gross = 0
  let itemsTaxable = 0
  let itemsGst = 0
  const rates = new Set<number>()

  for (const item of input.items) {
    const base = (Number(item.qty) || 0) * (Number(item.unit_price) || 0)
    const taxable = base - base * ((Number(item.discount_pct) || 0) / 100)
    const rate = Number(item.gst_pct) || 0
    gross += base
    itemsTaxable += taxable
    itemsGst += taxable * (rate / 100)
    rates.add(rate)
  }

  const extraCharges = amount(input.extraCharges)
  const extraChargesGstPct = extraCharges > 0 ? Math.min(amount(input.extraChargesGstPct), 100) : 0
  const extraChargesGst = extraCharges * (extraChargesGstPct / 100)
  if (extraChargesGstPct > 0) rates.add(extraChargesGstPct)

  const freight = amount(input.freight)
  const subTotal = itemsTaxable + extraCharges
  const gst = itemsGst + extraChargesGst

  return {
    gross,
    discount: gross - itemsTaxable,
    itemsTaxable,
    itemsGst,
    extraCharges,
    extraChargesGstPct,
    extraChargesGst,
    subTotal,
    gst,
    freight,
    grandTotal: subTotal + gst + freight,
    uniformGstPct: rates.size === 1 ? [...rates][0] : null,
  }
}

/** What is stored on the document: NULL = decide from the customer's state. */
export type StoredTaxType = 'intra' | 'inter' | null

export function normalizeTaxType(value: unknown): StoredTaxType {
  return value === 'intra' || value === 'inter' ? value : null
}

/** Terms are kept one per line; leading "1." style numbering is dropped. */
export function parseTerms(value: unknown): string[] {
  const lines = Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(/\r?\n/) : []
  return lines.map((line) => line.replace(/^\s*\d+\s*[.)]\s*/, '').trim()).filter(Boolean)
}

// ---------------------------------------------------------------------------
// Columns added by migration 0017
// ---------------------------------------------------------------------------

export const EXTRAS_SETUP_MESSAGE =
  'Extra charges, GST type and custom terms need a database update first (migration 0017). Please ask the administrator to run it.'

export interface DocumentExtrasInput {
  extra_charges?: number | null
  extra_charges_gst_pct?: number | null
  tax_type?: string | null
  terms?: string | null
}

export interface DocumentExtraColumns {
  extra_charges: number
  extra_charges_gst_pct: number
  tax_type: StoredTaxType
  terms: string | null
}

/**
 * The 0017 columns for a save, and whether the user actually used any of them.
 * When the migration has not been run and none is used, the save simply leaves
 * them out; when one is used, the save stops with EXTRAS_SETUP_MESSAGE instead of
 * quietly dropping what was typed.
 */
export function documentExtraColumns(
  input: DocumentExtrasInput,
  totals: DocumentTotals,
): { columns: DocumentExtraColumns; used: boolean } {
  const terms = typeof input.terms === 'string' ? input.terms.trim().slice(0, 4000) : ''
  const columns: DocumentExtraColumns = {
    extra_charges: totals.extraCharges,
    extra_charges_gst_pct: totals.extraChargesGstPct,
    tax_type: normalizeTaxType(input.tax_type),
    terms: terms || null,
  }
  return {
    columns,
    used: columns.extra_charges > 0 || columns.tax_type !== null || columns.terms !== null,
  }
}
