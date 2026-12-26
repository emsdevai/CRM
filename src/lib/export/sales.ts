// The money of one invoice, in paise, worked out exactly as the printed invoice
// does (server/invoice-document.ts): same lines, same CGST + SGST or IGST
// decision, same card charge. Used by the GST register, Tally and the exports.

import { computeDocumentTotals, normalizeTaxType } from '../document-totals'
import { DEFAULT_SELLER_GSTIN, resolveGstSupply, type GstSupply } from '../gst'
import { toISTDate } from '../utils/dates'
import type { Row, TableRows } from './tables'

export const num = (value: unknown): number => {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}
export const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '')
export const obj = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {})

// toFixed first: 1.005 * 100 is 100.49999… and would lose a paisa.
export const paise = (rupees: number): number => Math.round(Number((rupees * 100).toFixed(4)))
export const rupees = (inPaise: number): number => inPaise / 100

/** India date of a timestamp or a plain date; '' when empty. */
export function day(value: unknown): string {
  const text = str(value)
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  return Number.isNaN(Date.parse(text)) ? '' : toISTDate(text)
}

export interface DateRange {
  from?: string | null
  to?: string | null
}

export const inRange = (date: string, range: DateRange): boolean =>
  (!range.from || (date !== '' && date >= range.from)) && (!range.to || (date !== '' && date <= range.to))

export const invoiceDay = (invoice: Row): string => day(invoice.invoice_date) || day(invoice.created_at)

export function byId(rows: Row[] | undefined): Map<string, Row> {
  return new Map((rows ?? []).map((row) => [str(row.id), row]))
}

export function groupBy(rows: Row[] | undefined, column: string): Map<string, Row[]> {
  const groups = new Map<string, Row[]>()
  for (const row of rows ?? []) {
    const key = str(row[column])
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

export interface Buyer {
  name: string
  phone: string
  gstin: string
  address: string
  city: string
  state: string
  pincode: string
}

export interface GstRateLine {
  rate: number
  taxable: number
  gst: number
}

export interface InvoiceFigures {
  invoice: Row
  items: Row[]
  /** The customer, or the lead when the invoice was made for one. */
  record: Row | null
  buyer: Buyer
  number: string
  date: string
  supply: GstSupply
  interState: boolean
  /** All amounts in paise. */
  sales: number
  extraCharges: number
  freight: number
  cardCharge: number
  cgst: number
  sgst: number
  igst: number
  /** What is left so that everything adds up to the total on the invoice. */
  roundOff: number
  total: number
  rates: GstRateLine[]
}

const CARD_GST_PCT = 18

function figuresOf(invoice: Row, items: Row[], record: Row | null): InvoiceFigures {
  const billed = obj(invoice.billed_to)
  // An address written on the invoice wins over the customer's record.
  const party = str(billed.name) ? billed : (record ?? {})
  const buyer: Buyer = {
    name: str(party.name),
    phone: str(party.phone),
    gstin: str(party.gst_number ?? record?.gst_number),
    address: str(party.address),
    city: str(party.city),
    state: str(party.state ?? record?.state),
    pincode: str(party.pincode),
  }

  const lines = items.map((item) => ({
    qty: num(item.qty), unit_price: num(item.unit_price), discount_pct: num(item.discount_pct), gst_pct: num(item.gst_pct),
  }))
  const totals = computeDocumentTotals({
    items: lines,
    extraCharges: num(invoice.extra_charges),
    extraChargesGstPct: num(invoice.extra_charges_gst_pct),
    freight: num(invoice.freight_charges),
  })
  const cardPct = num(invoice.card_surcharge_pct)
  const card = cardPct > 0 ? (totals.grandTotal * cardPct) / 100 : 0
  const cardGst = (card * CARD_GST_PCT) / 100

  const supply = resolveGstSupply({ sellerGstin: DEFAULT_SELLER_GSTIN, buyerGstin: buyer.gstin, buyerState: buyer.state })
  const interState = (normalizeTaxType(invoice.tax_type) ?? supply.type) === 'inter'

  const byRate = new Map<number, { taxable: number; gst: number }>()
  const addRate = (rate: number, taxable: number) => {
    if (taxable === 0) return
    const entry = byRate.get(rate) ?? { taxable: 0, gst: 0 }
    byRate.set(rate, { taxable: entry.taxable + taxable, gst: entry.gst + (taxable * rate) / 100 })
  }
  for (const line of lines) addRate(line.gst_pct, line.qty * line.unit_price * (1 - line.discount_pct / 100))
  addRate(totals.extraChargesGstPct, totals.extraCharges)
  addRate(CARD_GST_PCT, card)

  const gst = paise(totals.gst + cardGst)
  // The two halves are always equal, as GST requires; an odd paisa goes to Round Off.
  const half = interState ? 0 : Math.round(gst / 2)
  const parts = {
    sales: paise(totals.itemsTaxable),
    extraCharges: paise(totals.extraCharges),
    freight: paise(totals.freight),
    cardCharge: paise(card),
    cgst: half,
    sgst: half,
    igst: interState ? gst : 0,
  }
  const sum = Object.values(parts).reduce((a, b) => a + b, 0)
  const total = invoice.grand_total === null || invoice.grand_total === undefined ? sum : paise(num(invoice.grand_total))

  return {
    invoice, items, record, buyer, supply, interState, ...parts, total,
    number: str(invoice.invoice_no),
    date: invoiceDay(invoice),
    roundOff: total - sum,
    rates: [...byRate].sort(([a], [b]) => a - b).map(([rate, entry]) => ({ rate, taxable: paise(entry.taxable), gst: paise(entry.gst) })),
  }
}

/** Every invoice of the period, oldest first. */
export function invoiceFigures(tables: TableRows, range: DateRange = {}): InvoiceFigures[] {
  const customers = byId(tables.customers)
  const leads = byId(tables.leads)
  const items = groupBy(tables.invoice_items, 'invoice_id')
  return (tables.invoices ?? [])
    .filter((invoice) => inRange(invoiceDay(invoice), range))
    .map((invoice) =>
      figuresOf(
        invoice,
        items.get(str(invoice.id)) ?? [],
        customers.get(str(invoice.customer_id)) ?? leads.get(str(invoice.lead_id)) ?? null,
      ),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, 'en', { numeric: true }))
}

/** More than a rupee out: the total on the invoice does not match its own lines. */
export const doesNotAddUp = (figures: InvoiceFigures): boolean => Math.abs(figures.roundOff) > 100
