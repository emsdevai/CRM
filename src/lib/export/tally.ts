// Sales for TallyPrime and Tally.ERP 9, as the XML their "Import" reads.
//
// Two files, because Tally imports them in two steps: the ledgers (customers,
// sales, GST …), then one Sales voucher per invoice. In a voucher the customer's
// side is a debit, written as a negative amount with ISDEEMEDPOSITIVE "Yes"; the
// credits are positive. Every voucher adds up to zero.

import { stateCodeFromGstin, stateCodeFromName } from '../gst'
import { doesNotAddUp, invoiceFigures, num, rupees, str, type DateRange, type InvoiceFigures } from './sales'
import type { Sheet } from './datasets'
import type { Row, TableRows } from './tables'

export const TALLY_LEDGERS = {
  sales: 'Sales',
  extraCharges: 'Extra Charges',
  freight: 'Freight Charges',
  cardCharge: 'Card Charges Collected',
  cgst: 'Output CGST',
  sgst: 'Output SGST',
  igst: 'Output IGST',
  roundOff: 'Round Off',
} as const

/** Ledgers every Tally company starts with; a customer must not land in one of them. */
const BUILT_IN_LEDGERS = ['Cash', 'Profit & Loss A/c']

const STATES = [
  'Jammu & Kashmir', 'Himachal Pradesh', 'Punjab', 'Chandigarh', 'Uttarakhand', 'Haryana', 'Delhi', 'Rajasthan', 'Uttar Pradesh', 'Bihar', 'Sikkim',
  'Arunachal Pradesh', 'Nagaland', 'Manipur', 'Mizoram', 'Tripura', 'Meghalaya', 'Assam', 'West Bengal', 'Jharkhand', 'Odisha', 'Chhattisgarh',
  'Madhya Pradesh', 'Gujarat', 'Dadra & Nagar Haveli and Daman & Diu', 'Maharashtra', 'Karnataka', 'Goa', 'Lakshadweep', 'Kerala', 'Tamil Nadu', 'Puducherry',
  'Andaman & Nicobar Islands', 'Telangana', 'Andhra Pradesh', 'Ladakh',
]
const STATE_BY_CODE = new Map(STATES.map((name) => [stateCodeFromName(name), name]))

/** The state as Tally writes it, from the GST number first and the address after that. */
export function stateName(gstin: string, state: string): string {
  return STATE_BY_CODE.get(stateCodeFromGstin(gstin) ?? stateCodeFromName(state)) ?? ''
}

const validGstin = (gstin: string): string => {
  const value = gstin.replace(/\s+/g, '').toUpperCase()
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]{3}$/.test(value) && stateCodeFromGstin(value) ? value : ''
}

/**
 * Text for the XML. Characters XML 1.0 forbids are dropped; everything outside
 * plain English letters is written as a number, so the file reads the same
 * whatever encoding Tally assumes.
 */
export function xmlText(value: string): string {
  let out = ''
  for (const char of value) {
    const code = char.codePointAt(0)!
    const allowed = code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || code >= 0x10000
    if (!allowed) continue
    if (char === '&') out += '&amp;'
    else if (char === '<') out += '&lt;'
    else if (char === '>') out += '&gt;'
    else if (char === '"') out += '&quot;'
    else if (char === "'") out += '&apos;'
    else if (code < 0x20 || code > 0x7e) out += `&#${code};`
    else out += char
  }
  return out
}

const oneLine = (value: string, max: number): string => Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, max).join('').trim()
const tag = (name: string, value: string): string => `<${name}>${xmlText(value)}</${name}>`
const amount = (inPaise: number): string => rupees(inPaise).toFixed(2)
const compactDate = (date: string): string => date.replace(/-/g, '')
/** Tally sees "Ram Lal", "RAM LAL" and "Ram-Lal" as the same name. */
const nameKey = (name: string): string => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')

function envelope(report: string, messages: string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ENVELOPE>',
    '<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>',
    '<BODY><IMPORTDATA>',
    `<REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC>`,
    '<REQUESTDATA>',
    ...messages.map((message) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">\n${message}\n</TALLYMESSAGE>`),
    '</REQUESTDATA>',
    '</IMPORTDATA></BODY>',
    '</ENVELOPE>',
    '',
  ].join('\n')
}

// ── Party ledgers ───────────────────────────────────────────────────────────

const partyId = (f: InvoiceFigures): string => str(f.record?.id) || `name:${nameKey(f.buyer.name)}`

/**
 * One ledger name per person. Of several with the same name the first one added
 * keeps it and the others get their customer number, so the names are the same in
 * every export, whichever dates are chosen.
 */
function partyLedgers(tables: TableRows, figures: InvoiceFigures[]): Map<string, string> {
  const taken = new Set([...Object.values(TALLY_LEDGERS), ...BUILT_IN_LEDGERS].map(nameKey))
  const names = new Map<string, string>()
  const give = (id: string, name: string, extra: string) => {
    if (names.has(id)) return
    const base = oneLine(name, 60) || 'Customer without a name'
    let ledger = base
    for (let n = 1; taken.has(nameKey(ledger)); n++) ledger = `${base} (${oneLine(extra, 25)}${n > 1 ? ` ${n}` : ''})`
    taken.add(nameKey(ledger))
    names.set(id, ledger)
  }
  const oldestFirst = (a: Row, b: Row) => str(a.created_at).localeCompare(str(b.created_at)) || str(a.id).localeCompare(str(b.id))
  for (const customer of [...(tables.customers ?? [])].sort(oldestFirst)) {
    give(str(customer.id), str(customer.name), str(customer.customer_number) || str(customer.id).slice(0, 8))
  }
  const billed = new Set(figures.map(partyId))
  for (const lead of [...(tables.leads ?? [])].sort(oldestFirst)) {
    // Someone who became a customer has one ledger, whichever record the invoice was made for.
    const customer = names.get(str(lead.customer_id))
    if (customer) names.set(str(lead.id), customer)
    else if (billed.has(str(lead.id))) give(str(lead.id), str(lead.name), `Lead ${str(lead.id).slice(0, 8)}`)
  }
  for (const f of figures) give(partyId(f), f.buyer.name, `Invoice ${f.number}`)
  return names
}

function partyLedgerXml(name: string, f: InvoiceFigures, from: string): string {
  // The customer's own record first; the address on the invoice fills the gaps.
  const pick = (column: string, fallback: string) => str(f.record?.[column]) || fallback
  const gstin = validGstin(pick('gst_number', f.buyer.gstin))
  const state = stateName(gstin, pick('state', f.buyer.state))
  const address = [pick('address', f.buyer.address), pick('city', f.buyer.city)].map((line) => oneLine(line, 200)).filter(Boolean)
  const addressXml = address.length > 0 ? `<ADDRESS.LIST TYPE="String">${address.map((line) => tag('ADDRESS', line)).join('')}</ADDRESS.LIST>` : ''
  const pincode = pick('pincode', f.buyer.pincode)
  const phone = pick('phone', f.buyer.phone)
  const place = `${state ? tag('STATE', state) : ''}${tag('COUNTRY', 'India')}${pincode ? tag('PINCODE', pincode) : ''}`
  return [
    `<LEDGER NAME="${xmlText(name)}" ACTION="Create">`,
    `<NAME.LIST TYPE="String">${tag('NAME', name)}</NAME.LIST>`,
    tag('PARENT', 'Sundry Debtors'),
    addressXml,
    tag('COUNTRYNAME', 'India'),
    state && tag('LEDSTATENAME', state),
    pincode && tag('PINCODE', pincode),
    phone && tag('LEDGERMOBILE', phone),
    tag('GSTREGISTRATIONTYPE', gstin ? 'Regular' : 'Unregistered'),
    gstin && tag('PARTYGSTIN', gstin),
    // TallyPrime 3 and later keep the address and GST details in dated lists.
    `<LEDMAILINGDETAILS.LIST>${addressXml}${tag('APPLICABLEFROM', from)}${tag('MAILINGNAME', name)}${place}</LEDMAILINGDETAILS.LIST>`,
    `<LEDGSTREGDETAILS.LIST>${tag('APPLICABLEFROM', from)}${tag('GSTREGISTRATIONTYPE', gstin ? 'Regular' : 'Unregistered/Consumer')}${state ? tag('PLACEOFSUPPLY', state) : ''}${gstin ? tag('GSTIN', gstin) : ''}</LEDGSTREGDETAILS.LIST>`,
    '</LEDGER>',
  ].filter(Boolean).join('\n')
}

function plainLedgerXml(name: string, parent: string, extra = ''): string {
  return `<LEDGER NAME="${xmlText(name)}" ACTION="Create">\n<NAME.LIST TYPE="String">${tag('NAME', name)}</NAME.LIST>\n${tag('PARENT', parent)}${extra ? `\n${extra}` : ''}\n</LEDGER>`
}

const COMMON_LEDGERS = [
  plainLedgerXml(TALLY_LEDGERS.sales, 'Sales Accounts'),
  plainLedgerXml(TALLY_LEDGERS.cgst, 'Duties & Taxes', `${tag('TAXTYPE', 'GST')}${tag('GSTDUTYHEAD', 'CGST')}`),
  plainLedgerXml(TALLY_LEDGERS.sgst, 'Duties & Taxes', `${tag('TAXTYPE', 'GST')}${tag('GSTDUTYHEAD', 'SGST/UTGST')}`),
  plainLedgerXml(TALLY_LEDGERS.igst, 'Duties & Taxes', `${tag('TAXTYPE', 'GST')}${tag('GSTDUTYHEAD', 'IGST')}`),
  plainLedgerXml(TALLY_LEDGERS.extraCharges, 'Indirect Incomes'),
  plainLedgerXml(TALLY_LEDGERS.freight, 'Indirect Incomes'),
  plainLedgerXml(TALLY_LEDGERS.cardCharge, 'Indirect Incomes'),
  plainLedgerXml(TALLY_LEDGERS.roundOff, 'Indirect Expenses'),
]

// ── Vouchers ────────────────────────────────────────────────────────────────

/** One side of a voucher in paise, the way Tally signs it: debit below zero, credit above. */
interface Entry {
  ledger: string
  amount: number
  party?: boolean
}

export function voucherEntries(f: InvoiceFigures, party: string): Entry[] {
  const credits = (['sales', 'extraCharges', 'cgst', 'sgst', 'igst', 'freight', 'cardCharge', 'roundOff'] as const)
    .map((part): Entry => ({ ledger: TALLY_LEDGERS[part], amount: f[part] }))
    .filter((entry) => entry.amount !== 0)
  return [{ ledger: party, amount: -f.total, party: true }, ...credits]
}

function voucherXml(f: InvoiceFigures, party: string): string {
  const goods = f.items.map((item) => `${num(item.qty)} x ${str(item.name)}${str(item.sku) ? ` (${str(item.sku)})` : ''} @ ${num(item.unit_price)}`).join('; ')
  const state = stateName(f.buyer.gstin, f.buyer.state)
  const gstin = validGstin(f.buyer.gstin)
  const date = compactDate(f.date)
  return [
    // The id lets Tally recognise an invoice it already has, instead of adding it twice.
    `<VOUCHER REMOTEID="${xmlText(str(f.invoice.id))}" VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
    tag('DATE', date),
    tag('EFFECTIVEDATE', date),
    tag('GUID', str(f.invoice.id)),
    tag('VOUCHERTYPENAME', 'Sales'),
    tag('VOUCHERNUMBER', f.number),
    tag('REFERENCE', f.number),
    tag('PARTYLEDGERNAME', party),
    tag('PARTYNAME', party),
    state && tag('STATENAME', state),
    state && tag('PLACEOFSUPPLY', state),
    tag('COUNTRYOFRESIDENCE', 'India'),
    gstin && tag('PARTYGSTIN', gstin),
    tag('PERSISTEDVIEW', 'Accounting Voucher View'),
    tag('ISINVOICE', 'No'),
    tag('NARRATION', oneLine(`Invoice ${f.number}. ${goods}`, 1000)),
    ...voucherEntries(f, party).map((entry) =>
      [
        '<ALLLEDGERENTRIES.LIST>',
        tag('LEDGERNAME', entry.ledger),
        tag('ISDEEMEDPOSITIVE', entry.amount < 0 ? 'Yes' : 'No'),
        entry.party ? tag('ISPARTYLEDGER', 'Yes') : '',
        tag('AMOUNT', amount(entry.amount)),
        '</ALLLEDGERENTRIES.LIST>',
      ].join(''),
    ),
    '</VOUCHER>',
  ].filter(Boolean).join('\n')
}

export interface TallyExport {
  ledgersXml: string
  vouchersXml: string
  invoices: number
  /** Things the accountant should look at, one line each. */
  checks: string[]
}

export function buildTally(tables: TableRows, range: DateRange): TallyExport {
  const all = invoiceFigures(tables, range)
  const checks: string[] = []
  const figures = all.filter((f) => {
    if (f.total > 0 && f.date) return true
    checks.push(`${f.number}: left out, because it has no ${f.date ? 'amount' : 'date'}.`)
    return false
  })
  const ledgers = partyLedgers(tables, figures)
  const from = compactDate(figures[0]?.date ?? range.from ?? '')

  const seen = new Map<string, InvoiceFigures>()
  for (const f of figures) {
    const ledger = ledgers.get(partyId(f))!
    // The latest invoice has the latest address.
    seen.set(ledger, f)
    if (doesNotAddUp(f)) {
      checks.push(`${f.number}: the total on the invoice is Rs ${amount(f.total)}, but its lines add up to Rs ${amount(f.total - f.roundOff)}. The difference is in "${TALLY_LEDGERS.roundOff}".`)
    }
    if (!f.supply.known && !f.invoice.tax_type) checks.push(`${f.number}: the state of ${f.buyer.name || 'the customer'} is not known, so CGST + SGST was used.`)
    if (f.buyer.gstin && !validGstin(f.buyer.gstin)) checks.push(`${f.number}: "${f.buyer.gstin}" is not a correct GST number, so it was left out.`)
  }

  return {
    ledgersXml: envelope('All Masters', [...COMMON_LEDGERS, ...[...seen].map(([name, f]) => partyLedgerXml(name, f, from))]),
    vouchersXml: envelope('Vouchers', figures.map((f) => voucherXml(f, ledgers.get(partyId(f))!))),
    invoices: figures.length,
    checks,
  }
}

export const TALLY_HELP = [
  'How to bring these sales into Tally',
  '',
  'Take a backup of your Tally company first, and try one month before the rest.',
  '',
  'TallyPrime:',
  '1. Open the company, then choose Import > Masters and pick the file "1-ledgers.xml".',
  '2. Choose Import > Transactions and pick the file "2-sales.xml".',
  '',
  'Tally.ERP 9: Gateway of Tally > Import Data > Masters, then Vouchers, with the same two files.',
  '',
  'Good to know:',
  '- To keep our invoice numbers, set the numbering of the Sales voucher type to Manual in Tally. The number is also in the Reference field.',
  '- Each invoice is one Sales voucher. The items are written in the narration; stock in Tally does not change.',
  '- Customers are put under Sundry Debtors. If two have the same name, the second one has the customer number behind it.',
  '- Payments received are not included.',
  '- HSN codes and GST rates are not in the vouchers. For the GST return use the CSV files in this ZIP.',
].join('\r\n')

// ── GST sales register ──────────────────────────────────────────────────────

/** One sheet with a row per invoice, and one with a row per invoice and GST rate. */
export function gstRegister(tables: TableRows, range: DateRange): Sheet[] {
  const figures = invoiceFigures(tables, range)
  const buyer = (f: InvoiceFigures) => [f.number, f.date, f.buyer.name, f.buyer.gstin, stateName(f.buyer.gstin, f.buyer.state) || f.buyer.state]
  const buyerHeadings = ['Invoice number', 'Date', 'Customer', 'GST number', 'State']
  return [
    {
      name: 'gst-sales-register', label: 'GST sales register',
      headings: [...buyerHeadings, 'GST type', 'Value before GST', 'CGST', 'SGST', 'IGST', 'Freight (no GST)', 'Round off', 'Invoice total'],
      rows: figures.map((f) => [
        ...buyer(f), f.interState ? 'IGST' : 'CGST + SGST', rupees(f.sales + f.extraCharges + f.cardCharge),
        rupees(f.cgst), rupees(f.sgst), rupees(f.igst), rupees(f.freight), rupees(f.roundOff), rupees(f.total),
      ]),
    },
    {
      name: 'gst-by-rate', label: 'GST by rate',
      headings: [...buyerHeadings, 'GST %', 'Value before GST', 'CGST', 'SGST', 'IGST'],
      rows: figures.flatMap((f) => f.rates.map((line) => [
        ...buyer(f), line.rate, rupees(line.taxable),
        ...(f.interState ? [0, 0, rupees(line.gst)] : [rupees(Math.round(line.gst / 2)), rupees(Math.round(line.gst / 2)), 0]),
      ])),
    },
  ]
}
