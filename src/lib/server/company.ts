import 'server-only'

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { DEFAULT_QUOTATION_TERMS } from '@/lib/documents/quotation-html'
import { parseTerms } from '@/lib/document-totals'
import { DEFAULT_SELLER_GSTIN } from '@/lib/gst'
import { resolveGstView, type GstView } from '@/lib/gst-view'

export interface DocumentDefaults {
  /** The company's standard terms, one per line. */
  standardTerms: string
  sellerGstin: string
  /** How GST is written on a quotation unless another way is chosen. */
  gstView: GstView
}

/** What a new quotation or invoice starts from: the standard terms and the company GSTIN. */
export const getDocumentDefaults = cache(async (): Promise<DocumentDefaults> => {
  let settings: Record<string, unknown> = {}
  try {
    const supabase = await createClient()
    const { data } = await supabase.from('business_settings').select('value').eq('key', 'company').maybeSingle()
    settings = ((data as { value?: Record<string, unknown> } | null)?.value ?? {}) as Record<string, unknown>
  } catch {
    // fall through to the built-in defaults
  }
  const terms = parseTerms(settings.quotation_terms)
  const gstin = typeof settings.gst_number === 'string' ? settings.gst_number.trim() : ''
  return {
    standardTerms: (terms.length > 0 ? terms : DEFAULT_QUOTATION_TERMS).join('\n'),
    sellerGstin: gstin || DEFAULT_SELLER_GSTIN,
    gstView: resolveGstView(null, settings.quotation_gst_mode),
  }
})
