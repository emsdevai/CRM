// What each "Export" button gives: which tables are read, and how their rows
// become sheets with plain headings. Works on plain rows, so it runs in the
// browser and is tested without a database.

import type { Cell } from './csv'
import type { PhotoBucket } from './images'
import { byId, day, groupBy, inRange, invoiceFigures, num, obj, rupees, str, type DateRange, type InvoiceFigures } from './sales'
import type { Row, TableName, TableRows } from './tables'

/** A photo that belongs in the images folder of the ZIP. */
export interface PhotoRef {
  /** Full address, or for a private photo its path inside `bucket`. */
  source: string
  bucket?: PhotoBucket
  /** File name wanted, without the ending: the SKU, quotation number, order number. */
  name: string
}

/** A cell that names its photo files in a ZIP, and shows links in a plain CSV. */
export interface PhotoCell {
  photos: PhotoRef[]
}

export type SheetCell = Cell | PhotoCell

export const isPhotoCell = (cell: SheetCell): cell is PhotoCell => typeof cell === 'object' && cell !== null

export interface Sheet {
  /** File name without the ending. */
  name: string
  label: string
  headings: string[]
  rows: SheetCell[][]
}

export type DatasetKey =
  | 'products' | 'leads' | 'customers' | 'quotations' | 'invoices' | 'deliveries' | 'orders' | 'offers' | 'staff' | 'analytics'

export interface Dataset {
  label: string
  description: string
  /** Read in this order. The first one must exist; the others may not be set up yet. */
  tables: TableName[]
  /** What the from and to dates apply to; empty = no dates to choose. */
  dates?: string
  hasPhotos?: boolean
  sheets: { name: string; label: string }[]
  build(tables: TableRows, range: DateRange): Sheet[]
}

type Column = [heading: string, value: (row: Row) => SheetCell]

const table = (name: string, label: string, columns: Column[], rows: Row[]): Sheet => ({
  name, label,
  headings: columns.map(([heading]) => heading),
  rows: rows.map((row) => columns.map(([, value]) => value(row))),
})

// ── Cells ───────────────────────────────────────────────────────────────────
const text = (column: string): Column[1] => (row) => str(row[column])
const number = (column: string): Column[1] => (row) => (row[column] === null || row[column] === undefined ? null : Math.round(num(row[column]) * 100) / 100)
const date = (column: string): Column[1] => (row) => day(row[column])
const yesNo = (column: string): Column[1] => (row) => (typeof row[column] === 'boolean' ? (row[column] as boolean) : null)
/** Excel would work out "+91-98765-43210" as a sum, so the dashes become spaces. */
const phone = (column: string): Column[1] => (row) => str(row[column]).replace(/[-().]+/g, ' ').replace(/\s+/g, ' ').trim()
const time = (value: unknown): string => {
  const at = Date.parse(str(value))
  return Number.isNaN(at)
    ? ''
    : new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
}
const words = (value: unknown): string => {
  const entries = Object.entries(obj(value)).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
  return entries.map(([key, v]) => `${key.replace(/_/g, ' ')}: ${String(v)}`).join('; ')
}
const address = (value: unknown): string => {
  const a = obj(value)
  return [a.name, a.address, a.city, a.state, a.pincode, a.phone].map(str).filter(Boolean).join(', ')
}
const photo = (source: string, name: string): PhotoCell | null => (source ? { photos: [{ source, name }] } : null)

const byTime = (rows: Row[] | undefined, column = 'created_at'): Row[] =>
  [...(rows ?? [])].sort((a, b) => str(a[column]).localeCompare(str(b[column])))

const nameIn = (people: Map<string, Row>, column: string): Column[1] => (row) => {
  const person = people.get(str(row[column]))
  return person ? str(person.name) || str(person.email) : ''
}

export const quotationDay = (quotation: Row): string => day(quotation.quotation_date) || day(quotation.created_at)

const PAID = ['Paid', 'Partially Paid']
/** The Analytics page counts an invoice as a sale once something has been paid. */
const isSale = (figures: InvoiceFigures): boolean => PAID.includes(str(figures.invoice.payment_status))

const percent = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)
const round = (value: number): number => Math.round(value * 100) / 100

export const DATASETS: Record<DatasetKey, Dataset> = {
  products: {
    label: 'Inventory',
    description: 'All products with prices, cost, stock and photos',
    tables: ['products'],
    hasPhotos: true,
    sheets: [{ name: 'products', label: 'Products' }],
    build: (t) => [
      table('products', 'Products', [
        ['SKU', text('sku')], ['Name', text('name')], ['Category', text('category')], ['Subcategory', text('subcategory')],
        ['Material', text('family')], ['Type', text('type')], ['HSN code', text('hsn_code')], ['Barcode', text('barcode')],
        ['Selling price', number('price')], ['Cost price', number('cost')], ['Margin %', number('margin_pct')], ['GST %', number('gst_pct')],
        ['Stock', number('stock')], ['Reorder level', number('reorder_level')], ['Units sold', number('sold_count')],
        ['Stock value at cost', (p) => (p.cost === null || p.cost === undefined ? null : round(num(p.stock) * num(p.cost)))],
        ['Description', text('description')], ['Custom details', (p) => words(p.metadata)], ['Added on', date('created_at')],
        ['Photo', (p) => photo(str(p.image_url), str(p.sku) || str(p.name))],
      ], [...(t.products ?? [])].sort((a, b) => str(a.sku).localeCompare(str(b.sku), 'en', { numeric: true }))),
    ],
  },

  leads: {
    label: 'Leads',
    description: 'All leads with stage, source and who looks after them',
    tables: ['leads', 'profiles', 'lead_activities'],
    dates: 'Lead added',
    sheets: [{ name: 'leads', label: 'Leads' }, { name: 'lead-history', label: 'Lead history' }],
    build: (t, range) => {
      const people = byId(t.profiles)
      const leads = byTime(t.leads).filter((lead) => inRange(day(lead.created_at), range))
      const kept = byId(leads)
      return [
        table('leads', 'Leads', [
          ['Name', text('name')], ['Phone', phone('phone')], ['Email', text('email')], ['Address', text('address')], ['City', text('city')], ['State', text('state')],
          ['Stage', text('stage')], ['Source', text('source')], ['Assigned to', nameIn(people, 'assigned_to')],
          ['Interested in', (l) => (Array.isArray(l.interested_categories) ? l.interested_categories.map(str).join(', ') : '')],
          ['Estimated value', number('estimated_value')], ['About', (l) => words(l.demographic)], ['Notes', text('notes')],
          ['Is a customer', (l) => Boolean(l.customer_id)], ['Added on', date('created_at')], ['Last changed on', date('updated_at')],
        ], leads),
        table('lead-history', 'Lead history', [
          ['Lead', (a) => str(kept.get(str(a.lead_id))?.name)], ['Phone', (a) => phone('phone')(kept.get(str(a.lead_id)) ?? {})],
          ['Date', date('created_at')], ['Time', (a) => time(a.created_at)], ['What', text('type')], ['Details', text('text')], ['By', nameIn(people, 'by')],
        ], byTime(t.lead_activities).filter((entry) => kept.has(str(entry.lead_id)))),
      ]
    },
  },

  customers: {
    label: 'Customers',
    description: 'All customers with address, GST number and total spent',
    tables: ['customers', 'profiles', 'invoices'],
    sheets: [{ name: 'customers', label: 'Customers' }],
    build: (t) => {
      const people = byId(t.profiles)
      const invoices = groupBy(t.invoices, 'customer_id')
      return [
        table('customers', 'Customers', [
          ['Customer number', text('customer_number')], ['Name', text('name')], ['Phone', phone('phone')], ['Email', text('email')],
          ['GST number', text('gst_number')], ['Address', text('address')], ['City', text('city')], ['State', text('state')], ['PIN code', text('pincode')],
          ['Total spent', number('total_spent')], ['Invoices', (c) => invoices.get(str(c.id))?.length ?? 0],
          ['Salesperson', nameIn(people, 'salesperson_id')], ['About', (c) => words(c.demographic)], ['Customer since', date('created_at')],
        ], byTime(t.customers)),
      ]
    },
  },

  quotations: {
    label: 'Quotations',
    description: 'All quotations and the items on them, with photos',
    tables: ['quotations', 'quotation_items', 'customers', 'leads', 'profiles'],
    dates: 'Quotation date',
    hasPhotos: true,
    sheets: [{ name: 'quotations', label: 'Quotations' }, { name: 'quotation-items', label: 'Quotation items' }],
    build: (t, range) => {
      const people = byId(t.profiles)
      const customers = byId(t.customers)
      const leads = byId(t.leads)
      const who = (q: Row) => customers.get(str(q.customer_id)) ?? leads.get(str(q.lead_id)) ?? {}
      const label = (q: Row) => str(q.quote_no) || str(q.id).slice(0, 8)
      const quotations = byTime(t.quotations).filter((q) => inRange(quotationDay(q), range))
      const items = groupBy(t.quotation_items, 'quotation_id')
      const lines = quotations.flatMap((q) =>
        [...(items.get(str(q.id)) ?? [])]
          .sort((a, b) => num(a.sort_order) - num(b.sort_order))
          .map((item, index): Row => ({ ...item, label: label(q), date: quotationDay(q), customer: str(who(q).name), line: index + 1 })),
      )
      return [
        table('quotations', 'Quotations', [
          ['Quotation number', label], ['Date', quotationDay], ['Title', text('title')],
          ['Customer', (q) => str(obj(q.billed_to).name) || str(who(q).name)], ['Phone', (q) => phone('phone')(who(q))], ['City', (q) => str(who(q).city)],
          ['Stage', text('stage')], ['Amount before discount', number('subtotal')], ['Discount', number('discount_total')],
          ['Extra charges', number('extra_charges')], ['GST', number('gst_total')], ['Freight', number('freight_charges')], ['Grand total', number('grand_total')],
          ['Billed to', (q) => address(q.billed_to)], ['Shipped to', (q) => address(q.shipped_to)],
          ['Made by', nameIn(people, 'created_by')], ['Approved by', nameIn(people, 'approved_by')], ['Rejected by', nameIn(people, 'rejected_by')],
          ['Reason for rejection', text('reject_reason')], ['Notes', text('notes')], ['Terms', text('terms')],
        ], quotations),
        table('quotation-items', 'Quotation items', [
          ['Quotation number', text('label')], ['Date', text('date')], ['Customer', text('customer')], ['Line', number('line')],
          ['Item', text('name')], ['SKU', text('sku')], ['Description', text('custom_description')], ['Quantity', number('qty')], ['Rate', number('unit_price')],
          ['Discount %', number('discount_pct')], ['Value before GST', number('taxable')], ['GST %', number('gst_pct')], ['GST', number('gst_amt')], ['Total', number('line_total')],
          ['Photo', (i) => photo(str(i.image_url), `${str(i.label)} ${str(i.sku) || str(i.name)}`)],
        ], lines),
      ]
    },
  },

  invoices: {
    label: 'Invoices',
    description: 'All invoices and the items on them, with photos',
    tables: ['invoices', 'invoice_items', 'customers', 'leads', 'products', 'profiles'],
    dates: 'Invoice date',
    hasPhotos: true,
    sheets: [{ name: 'invoices', label: 'Invoices' }, { name: 'invoice-items', label: 'Invoice items' }],
    build: (t, range) => {
      const people = byId(t.profiles)
      const products = byId(t.products)
      const all = invoiceFigures(t, range)
      const columns: [string, (figures: InvoiceFigures) => SheetCell][] = [
        ['Invoice number', (f) => f.number], ['Date', (f) => f.date], ['Customer', (f) => f.buyer.name],
        ['Phone', (f) => phone('phone')({ phone: f.buyer.phone })], ['GST number', (f) => f.buyer.gstin], ['City', (f) => f.buyer.city], ['State', (f) => f.buyer.state],
        ['Amount before discount', (f) => number('subtotal')(f.invoice)], ['Discount', (f) => number('discount_total')(f.invoice)],
        ['Extra charges', (f) => rupees(f.extraCharges)], ['CGST', (f) => rupees(f.cgst)], ['SGST', (f) => rupees(f.sgst)], ['IGST', (f) => rupees(f.igst)],
        ['Freight', (f) => rupees(f.freight)], ['Card charge before GST', (f) => rupees(f.cardCharge)], ['Grand total', (f) => rupees(f.total)],
        ['Payment status', (f) => str(f.invoice.payment_status)], ['Payment method', (f) => str(f.invoice.payment_method) || str(f.invoice.payment_mode)],
        ['Payment reference', (f) => str(f.invoice.payment_reference)], ['Salesperson', (f) => nameIn(people, 'salesperson_id')(f.invoice)],
        ['Billed to', (f) => address(f.invoice.billed_to)], ['Shipped to', (f) => address(f.invoice.shipped_to)],
        ['Delivery due', (f) => day(f.invoice.expected_delivery_date)], ['Delivery status', (f) => str(f.invoice.delivery_status)],
      ]
      const lines = all.flatMap((f) => f.items.map((item): Row => ({ ...item, number: f.number, date: f.date, customer: f.buyer.name })))
      const product = (item: Row) => products.get(str(item.product_id)) ?? {}
      const taxable = (i: Row) => num(i.qty) * num(i.unit_price) * (1 - num(i.discount_pct) / 100)
      return [
        { name: 'invoices', label: 'Invoices', headings: columns.map(([heading]) => heading), rows: all.map((f) => columns.map(([, value]) => value(f))) },
        table('invoice-items', 'Invoice items', [
          ['Invoice number', text('number')], ['Date', text('date')], ['Customer', text('customer')], ['Item', text('name')], ['SKU', text('sku')],
          ['HSN code', (i) => str(product(i).hsn_code) || str(i.hsn_code)], ['Description', text('custom_description')],
          ['Quantity', number('qty')], ['Rate', number('unit_price')], ['Discount %', number('discount_pct')], ['Value before GST', (i) => round(taxable(i))],
          ['GST %', number('gst_pct')], ['GST', (i) => round((taxable(i) * num(i.gst_pct)) / 100)], ['Total', number('line_total')],
          ['Photo', (i) => photo(str(i.image_url), `${str(i.number)} ${str(i.sku) || str(i.name)}`)],
        ], lines),
      ]
    },
  },

  deliveries: {
    label: 'Deliveries',
    description: 'What has to be delivered, where and by when',
    tables: ['invoices', 'invoice_items', 'customers', 'leads', 'profiles'],
    dates: 'Invoice date',
    sheets: [{ name: 'deliveries', label: 'Deliveries' }],
    build: (t, range) => {
      const people = byId(t.profiles)
      const rows = invoiceFigures(t, range).map((f): Row => {
        const shipped = str(obj(f.invoice.shipped_to).name) ? obj(f.invoice.shipped_to) : { ...f.buyer }
        return {
          ...f.invoice, number: f.number, date: f.date, total: rupees(f.total),
          customer: f.buyer.name, phone: str(shipped.phone) || f.buyer.phone, deliver_to: address({ ...shipped, phone: '' }),
          goods: f.items.map((item) => `${num(item.qty)} x ${str(item.name)}`).join('; '),
        }
      })
      return [
        table('deliveries', 'Deliveries', [
          ['Invoice number', text('number')], ['Invoice date', text('date')], ['Customer', text('customer')], ['Phone', phone('phone')], ['Deliver to', text('deliver_to')],
          ['Items', text('goods')], ['Delivery due', date('expected_delivery_date')], ['Delivery status', text('delivery_status')], ['Delivered on', date('delivered_at')],
          ['Delivery notes', text('delivery_notes')], ['Invoice total', number('total')], ['Payment status', text('payment_status')], ['Salesperson', nameIn(people, 'salesperson_id')],
        ], rows.sort((a, b) => (day(a.expected_delivery_date) || '9').localeCompare(day(b.expected_delivery_date) || '9'))),
      ]
    },
  },

  orders: {
    label: 'Orders',
    description: 'Custom orders with items, amounts, payments and photos',
    tables: ['orders', 'order_items', 'order_money', 'order_payments', 'order_departments', 'profiles'],
    dates: 'Order date',
    hasPhotos: true,
    sheets: [{ name: 'orders', label: 'Orders' }, { name: 'order-items', label: 'Order items' }, { name: 'order-payments', label: 'Order payments' }],
    build: (t, range) => {
      const people = byId(t.profiles)
      const departments = byId(t.order_departments)
      const orders = [...(t.orders ?? [])].filter((o) => inRange(day(o.order_date), range)).sort((a, b) => num(a.order_no) - num(b.order_no))
      const kept = byId(orders)
      const money = new Map((t.order_money ?? []).map((row) => [str(row.order_id), row]))
      const payments = groupBy(t.order_payments, 'order_id')
      const items = groupBy(t.order_items, 'order_id')
      const paid = (o: Row) => round((payments.get(str(o.id)) ?? []).reduce((sum, p) => sum + num(p.amount), 0))
      const orderNo = (row: Row) => num(kept.get(str(row.order_id))?.order_no)
      const rate = (item: Row): number | null => {
        const value = obj(money.get(str(item.order_id))?.rates)[str(item.id)]
        return value === null || value === undefined ? null : num(value)
      }
      return [
        table('orders', 'Orders', [
          ['Order number', number('order_no')], ['Order date', date('order_date')], ['Customer', text('customer_name')], ['Phone', phone('customer_phone')],
          ['Address', text('address')], ['City', text('city')], ['State', text('state')], ['Stage', text('stage')],
          ['Department', (o) => str(departments.get(str(o.department_id))?.name)], ['Factory date', date('factory_delivery_date')], ['Customer delivery date', date('customer_delivery_date')],
          ['Order taken by', nameIn(people, 'taken_by')], ['Assigned to', nameIn(people, 'assigned_to')], ['Instructions', text('instructions')],
          ['Total', (o) => num(money.get(str(o.id))?.total)], ['Paid', paid], ['Balance', (o) => round(num(money.get(str(o.id))?.total) - paid(o))],
          ['Photos', (o) => ({
            photos: (Array.isArray(o.photos) ? o.photos : []).map(str).filter(Boolean)
              .map((source): PhotoRef => ({ source, bucket: 'order-photos', name: `Order ${num(o.order_no)}` })),
          })],
        ], orders),
        table('order-items', 'Order items', [
          ['Order number', orderNo], ['Item', text('name')], ['Size', text('size')], ['Description', text('description')], ['Quantity', number('qty')],
          ['Rate', rate], ['Amount', (i) => { const r = rate(i); return r === null ? null : round(r * num(i.qty)) }],
        ], orders.flatMap((o) => [...(items.get(str(o.id)) ?? [])].sort((a, b) => num(a.sort_order) - num(b.sort_order)))),
        table('order-payments', 'Order payments', [
          ['Order number', orderNo], ['Customer', (p) => str(kept.get(str(p.order_id))?.customer_name)], ['Paid on', date('paid_on')],
          ['Amount', number('amount')], ['Method', text('method')], ['Note', text('note')], ['Entered by', nameIn(people, 'created_by')],
        ], orders.flatMap((o) => byTime(payments.get(str(o.id)), 'paid_on'))),
      ]
    },
  },

  offers: {
    label: 'Offers',
    description: 'All offers with their dates and what they apply to',
    tables: ['offers'],
    sheets: [{ name: 'offers', label: 'Offers' }],
    build: (t) => [
      table('offers', 'Offers', [
        ['Offer', text('title')], ['Category', (o) => str(o.category) || 'All'], ['Subcategory', (o) => str(o.subcategory) || 'All'], ['Material', (o) => str(o.family) || 'All'],
        ['Discount type', text('discount_type')], ['Discount', number('discount_value')], ['Starts on', date('start_date')], ['Ends on', date('end_date')], ['Switched on', yesNo('active')],
      ], byTime(t.offers)),
    ],
  },

  staff: {
    label: 'Staff and attendance',
    description: 'Team members, attendance, leave requests and leave balances',
    tables: ['profiles', 'app_roles', 'attendance_records', 'leave_applications', 'leave_balances', 'leave_types'],
    dates: 'Attendance and leave dates',
    sheets: [
      { name: 'attendance', label: 'Attendance' }, { name: 'leave-requests', label: 'Leave requests' },
      { name: 'leave-balances', label: 'Leave balances' }, { name: 'team', label: 'Team members' },
    ],
    build: (t, range) => {
      const people = byId(t.profiles)
      const roles = byId(t.app_roles)
      const types = byId(t.leave_types)
      const leaveType = (row: Row) => str(types.get(str(row.leave_type_id))?.name)
      return [
        table('attendance', 'Attendance', [
          ['Name', nameIn(people, 'employee_id')], ['Date', date('date')], ['Status', text('status')], ['In', (a) => time(a.check_in)], ['Out', (a) => time(a.check_out)],
          ['Hours', number('work_hours')], ['Notes', text('notes')], ['Marked by', nameIn(people, 'marked_by')],
        ], byTime(t.attendance_records, 'date').filter((a) => inRange(day(a.date), range))),
        table('leave-requests', 'Leave requests', [
          ['Name', nameIn(people, 'employee_id')], ['Leave type', leaveType], ['From', date('start_date')], ['To', date('end_date')], ['Days', number('days_requested')],
          ['Half day', yesNo('half_day')], ['Reason', text('reason')], ['Status', text('status')], ['Checked by', nameIn(people, 'reviewed_by')], ['Note', text('review_note')],
        ], byTime(t.leave_applications, 'start_date').filter((l) => (!range.from || day(l.end_date) >= range.from) && (!range.to || day(l.start_date) <= range.to))),
        table('leave-balances', 'Leave balances', [
          ['Name', nameIn(people, 'employee_id')], ['Leave type', leaveType], ['Year', number('year')], ['Total days', number('total_days')], ['Used', number('used_days')],
          ['Waiting for approval', number('pending_days')], ['Left', (b) => num(b.total_days) - num(b.used_days) - num(b.pending_days)],
        ], [...(t.leave_balances ?? [])].sort((a, b) => num(a.year) - num(b.year))),
        table('team', 'Team members', [
          ['Name', text('name')], ['Email', text('email')], ['Phone', phone('phone')], ['Role', (p) => str(roles.get(str(p.custom_role_id))?.name) || str(p.role)],
          ['Manager', nameIn(people, 'manager_id')], ['Yearly target', number('annual_target')], ['Own discount limit %', number('max_discount_pct')], ['Added on', date('created_at')],
        ], byTime(t.profiles)),
      ]
    },
  },

  analytics: {
    label: 'Sales figures',
    description: 'Revenue, cost, margin and GST by month, category and salesperson',
    tables: ['invoices', 'invoice_items', 'customers', 'leads', 'products', 'profiles', 'monthly_cogs_overrides'],
    dates: 'Invoice date',
    sheets: [{ name: 'by-month', label: 'By month' }, { name: 'by-category', label: 'By category' }, { name: 'by-salesperson', label: 'By salesperson' }],
    build: buildAnalytics,
  },
}

/**
 * The same sums as the Analytics page: a sale is an invoice that is paid or part
 * paid, revenue is its grand total, cost is quantity × the product's cost price,
 * and a monthly cost typed by hand replaces the calculated one.
 */
function buildAnalytics(t: TableRows, range: DateRange): Sheet[] {
  const products = byId(t.products)
  const people = byId(t.profiles)
  const all = invoiceFigures(t, range)
  const itemCost = (item: Row) => num(item.qty) * num(products.get(str(item.product_id))?.cost)
  const costOf = (f: InvoiceFigures) => f.items.reduce((sum, item) => sum + itemCost(item), 0)
  const typed = new Map((t.monthly_cogs_overrides ?? []).map((row) => [str(row.month), num(row.cogs_override)]))

  const collect = (keyOf: (f: InvoiceFigures) => string) => {
    const groups = new Map<string, { invoices: number; billed: number; gst: number; sales: number; revenue: number; cost: number }>()
    for (const f of all) {
      const key = keyOf(f)
      const g = groups.get(key) ?? { invoices: 0, billed: 0, gst: 0, sales: 0, revenue: 0, cost: 0 }
      g.invoices += 1
      g.billed += f.total
      g.gst += f.cgst + f.sgst + f.igst
      if (isSale(f)) {
        g.sales += 1
        g.revenue += f.total
        g.cost += costOf(f)
      }
      groups.set(key, g)
    }
    return groups
  }

  // A typed cost is for the whole month, so it does not fit half a month.
  const wholeMonth = (month: string) => {
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
    return (!range.from || range.from <= `${month}-01`) && (!range.to || range.to >= `${month}-${last}`)
  }

  const months = [...collect((f) => f.date.slice(0, 7))].sort(([a], [b]) => a.localeCompare(b)).map(([month, g]) => {
    const byHand = typed.has(month) && wholeMonth(month)
    const revenue = rupees(g.revenue)
    const cost = byHand ? typed.get(month)! : round(g.cost)
    return [month, g.invoices, rupees(g.billed), rupees(g.gst), g.sales, revenue, cost, byHand, round(revenue - cost), percent(revenue - cost, revenue)]
  })

  const categories = new Map<string, { units: number; withGst: number; before: number; cost: number }>()
  for (const item of all.filter(isSale).flatMap((f) => f.items)) {
    const key = str(products.get(str(item.product_id))?.category) || 'Uncategorized'
    const g = categories.get(key) ?? { units: 0, withGst: 0, before: 0, cost: 0 }
    g.units += num(item.qty)
    g.withGst += num(item.line_total)
    g.before += num(item.qty) * num(item.unit_price) * (1 - num(item.discount_pct) / 100)
    g.cost += itemCost(item)
    categories.set(key, g)
  }

  const sellers = [...collect((f) => str(f.invoice.salesperson_id))].sort(([, a], [, b]) => b.revenue - a.revenue).map(([id, g]) => {
    const person = people.get(id)
    const revenue = rupees(g.revenue)
    return [str(person?.name) || str(person?.email) || 'Nobody', g.invoices, rupees(g.billed), rupees(g.gst), g.sales, revenue, round(g.cost), round(revenue - g.cost), percent(revenue - g.cost, revenue)]
  })

  return [
    {
      name: 'by-month', label: 'By month',
      headings: ['Month', 'Invoices made', 'Total billed', 'GST billed', 'Paid or part-paid invoices', 'Revenue (paid or part paid, with GST)', 'Cost of goods', 'Cost typed by hand', 'Gross profit', 'Margin %'],
      rows: months,
    },
    {
      name: 'by-category', label: 'By category',
      headings: ['Category', 'Units sold', 'Sales with GST', 'Sales before GST', 'GST', 'Cost of goods', 'Profit before GST', 'Margin % before GST'],
      rows: [...categories].sort(([, a], [, b]) => b.withGst - a.withGst).map(([name, g]) => [
        name, g.units, round(g.withGst), round(g.before), round(g.withGst - g.before), round(g.cost), round(g.before - g.cost), percent(g.before - g.cost, g.before),
      ]),
    },
    {
      name: 'by-salesperson', label: 'By salesperson',
      headings: ['Salesperson', 'Invoices made', 'Total billed', 'GST billed', 'Paid or part-paid invoices', 'Revenue (paid or part paid, with GST)', 'Cost of goods', 'Gross profit', 'Margin %'],
      rows: sellers,
    },
  ]
}

/** The same content as text, for reading without a spreadsheet. */
export function readableText(title: string, lines: string[], sheets: { label: string; headings: string[]; rows: Cell[][] }[]): string {
  const show = (cell: Cell) => (typeof cell === 'boolean' ? (cell ? 'Yes' : 'No') : String(cell ?? ''))
  const parts = [title, '='.repeat(title.length), ...lines, '']
  for (const sheet of sheets) {
    parts.push('', `${sheet.label} (${sheet.rows.length})`, '-'.repeat(40))
    for (const row of sheet.rows) {
      sheet.headings.forEach((heading, i) => {
        const value = show(row[i])
        if (value !== '') parts.push(`${heading}: ${value}`)
      })
      parts.push('')
    }
  }
  return parts.join('\r\n')
}
