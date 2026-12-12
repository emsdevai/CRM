// =============================================================================
// GST place-of-supply rules.
//
// A sale inside the seller's own state carries CGST + SGST (half the rate each).
// A sale to another state carries IGST (the full rate). The buyer's state comes
// from their GSTIN when they have one (its first two digits are the state code),
// otherwise from the state written in their address.
//
// Import-free so it can be unit-tested and used by any document.
// =============================================================================

/** GST state codes, keyed by the state name in lower case with only letters kept. */
const STATE_CODES: Record<string, string> = {
  jammuandkashmir: '01', jammukashmir: '01', jk: '01',
  himachalpradesh: '02', hp: '02',
  punjab: '03', pb: '03',
  chandigarh: '04', ch: '04',
  uttarakhand: '05', uttaranchal: '05', uk: '05',
  haryana: '06', hr: '06',
  delhi: '07', newdelhi: '07', nctofdelhi: '07', dl: '07',
  rajasthan: '08', rj: '08',
  uttarpradesh: '09', up: '09',
  bihar: '10', br: '10',
  sikkim: '11', sk: '11',
  arunachalpradesh: '12', ar: '12',
  nagaland: '13', nl: '13',
  manipur: '14', mn: '14',
  mizoram: '15', mz: '15',
  tripura: '16', tr: '16',
  meghalaya: '17', ml: '17',
  assam: '18', as: '18',
  westbengal: '19', wb: '19',
  jharkhand: '20', jh: '20',
  odisha: '21', orissa: '21', od: '21', or: '21',
  chhattisgarh: '22', chattisgarh: '22', cg: '22',
  madhyapradesh: '23', mp: '23',
  gujarat: '24', gujrat: '24', gj: '24',
  dadraandnagarhavelianddamananddiu: '26', dadraandnagarhaveli: '26', damananddiu: '26', dnhdd: '26',
  maharashtra: '27', mh: '27',
  karnataka: '29', ka: '29',
  goa: '30', ga: '30',
  lakshadweep: '31', ld: '31',
  kerala: '32', kl: '32',
  tamilnadu: '33', tn: '33',
  puducherry: '34', pondicherry: '34', py: '34',
  andamanandnicobarislands: '35', andamanandnicobar: '35', an: '35',
  telangana: '36', ts: '36', tg: '36',
  andhrapradesh: '37', ap: '37',
  ladakh: '38', la: '38',
}

const VALID_CODES = new Set([...Object.values(STATE_CODES), '97'])

/** The company's own GSTIN (Rajasthan), used when the company settings do not carry one. */
export const DEFAULT_SELLER_GSTIN = '08AAACJ3998B1ZI'

/** First two digits of a GSTIN, when it looks like one (15 characters, known state code). */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  const value = (gstin ?? '').replace(/\s+/g, '').toUpperCase()
  if (!/^\d{2}[A-Z0-9]{13}$/.test(value)) return null
  const code = value.slice(0, 2)
  return VALID_CODES.has(code) ? code : null
}

/** State code for a state written out in an address ("Rajasthan", "new delhi", "M.P."). */
export function stateCodeFromName(name: string | null | undefined): string | null {
  const key = (name ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '')
  return key ? (STATE_CODES[key] ?? null) : null
}

export type GstSupplyType = 'intra' | 'inter'

export interface GstSupply {
  /** intra = CGST + SGST, inter = IGST */
  type: GstSupplyType
  /** False when the buyer's state could not be worked out and intra-state was assumed. */
  known: boolean
  sellerStateCode: string | null
  buyerStateCode: string | null
}

export function resolveGstSupply(input: {
  sellerGstin?: string | null
  buyerGstin?: string | null
  buyerState?: string | null
}): GstSupply {
  const sellerStateCode = stateCodeFromGstin(input.sellerGstin)
  const buyerStateCode = stateCodeFromGstin(input.buyerGstin) ?? stateCodeFromName(input.buyerState)

  if (!sellerStateCode || !buyerStateCode) {
    return { type: 'intra', known: false, sellerStateCode, buyerStateCode }
  }
  return {
    type: sellerStateCode === buyerStateCode ? 'intra' : 'inter',
    known: true,
    sellerStateCode,
    buyerStateCode,
  }
}
