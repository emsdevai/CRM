// What the quotation and invoice forms keep for extra charges, the GST type and the
// terms, and how that maps to the stored columns. No React here, so server pages
// and the client forms can both use it.

import { resolveGstSupply, DEFAULT_SELLER_GSTIN } from './gst'

export type TaxTypeChoice = 'auto' | 'intra' | 'inter'

export interface ChargesValue {
  extraCharges: number
  /** Whether GST is charged on the extra charges. */
  extraGst: boolean
  extraGstPct: number
  taxType: TaxTypeChoice
}

export const EMPTY_CHARGES: ChargesValue = { extraCharges: 0, extraGst: false, extraGstPct: 18, taxType: 'auto' }

export function chargesFromRecord(record: Record<string, unknown> | null | undefined): ChargesValue {
  const extraCharges = Math.max(0, Number(record?.extra_charges) || 0)
  const pct = Math.max(0, Number(record?.extra_charges_gst_pct) || 0)
  const stored = record?.tax_type
  return {
    extraCharges,
    extraGst: extraCharges > 0 && pct > 0,
    extraGstPct: pct > 0 ? pct : 18,
    taxType: stored === 'intra' || stored === 'inter' ? stored : 'auto',
  }
}

/** The shape the save actions expect. */
export function chargesToInput(value: ChargesValue) {
  return {
    extra_charges: value.extraCharges,
    extra_charges_gst_pct: value.extraCharges > 0 && value.extraGst ? value.extraGstPct : 0,
    tax_type: value.taxType === 'auto' ? null : value.taxType,
  } as const
}

export interface BuyerPlace {
  gstin?: string | null
  state?: string | null
}

/** CGST + SGST or IGST for this document, and whether that had to be assumed. */
export function resolveTaxChoice(choice: TaxTypeChoice, buyer: BuyerPlace, sellerGstin?: string | null) {
  if (choice !== 'auto') return { interState: choice === 'inter', assumed: false, auto: false }
  const supply = resolveGstSupply({
    sellerGstin: sellerGstin || DEFAULT_SELLER_GSTIN,
    buyerGstin: buyer.gstin ?? '',
    buyerState: buyer.state ?? '',
  })
  return { interState: supply.type === 'inter', assumed: !supply.known, auto: true }
}

/** What to store: nothing when the terms are still the company's standard ones. */
export function termsToInput(value: string, standardTerms: string): string | null {
  const trimmed = value.trim()
  return trimmed && trimmed !== standardTerms.trim() ? trimmed : null
}
