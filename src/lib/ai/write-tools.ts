import 'server-only'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { readSendTarget, sendPath } from '@/lib/server/document-send'
import { displayWhatsappNumber } from '@/lib/whatsapp'
import { cleanLeadDraft } from '@/lib/ai/lead-draft'
import { PAYMENT_STATUSES } from '@/lib/constants'
import { DELIVERY_STATUSES } from '@/lib/delivery'
import type { Lists } from '@/lib/lists'
import { getLists } from '@/lib/server/lists'
import { quotationLabel } from '@/lib/quotation'
import type { SessionContext } from '@/lib/server/context'
import { createWalkInCustomer, updateCustomer } from '@/lib/actions/customers'
import { updateDelivery } from '@/lib/actions/deliveries'
import { adjustStock, createProduct, generateNextSku, updateProduct } from '@/lib/actions/inventory'
import {
  approveQuotation,
  convertToInvoice,
  createQuotation,
  rejectQuotation,
  cancelQuotation,
  updateQuotationFull,
  type QuotationItemInput,
} from '@/lib/actions/quotations'

// =============================================================================
// Tools with which the assistant fills in the CRM's forms for the user:
// customers, quotations, invoices (payment and delivery) and products.
// (The two lead tools live in tools.ts.)
//
// Every tool here calls the SAME server action the screen's own form calls, on
// the caller's own session. So the rules are the screen's rules — who may edit
// what, discount approval, invoice numbering, stock — and are not repeated here.
// Nothing here can delete.
// =============================================================================

type Row = Record<string, any>

export interface WriteTool<Schema extends z.ZodType, Name extends string = string> {
  name: Name
  label: string
  description: string
  schema: Schema
  run: (ctx: SessionContext, input: z.output<Schema>) => Promise<unknown>
}

function defineTool<Schema extends z.ZodType, const Name extends string>(tool: WriteTool<Schema, Name>): WriteTool<Schema, Name> {
  return tool
}

const categoryField = z.string().trim().min(1).max(60)

/** The category as it is spelled in the shop's list, or what to tell the assistant. */
function findCategory(lists: Lists, typed: string): { category: Lists['categories'][number]; error?: undefined } | { category?: undefined; error: string } {
  const category = lists.categories.find((entry) => entry.name.toLowerCase() === typed.toLowerCase())
  return category
    ? { category }
    : { error: `There is no category "${typed}". The categories are: ${lists.categories.map((entry) => entry.name).join(', ')}. Nothing was saved.` }
}

/** A subcategory spelled as in the list; one that is not in the list is kept as said. */
const findSubcategory = (category: Lists['categories'][number], typed: string) =>
  category.subcategories.find((name) => name.toLowerCase() === typed.toLowerCase()) ?? typed

const PAYMENT_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer'] as const

const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100
const idField = (what: string) => z.string().uuid().describe(`${what} from an earlier tool result.`)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** People say "quotation 3/26-27" and "invoice JB/2026/0002": the number works as well as the id. */
const numberOrIdField = (idName: string, example: string) =>
  z.string().trim().min(1).max(60).describe(`${idName} from an earlier tool result, or the number as the user said it (e.g. "${example}").`)

type Resolved = { id: string; error?: undefined } | { error: string; id?: undefined }

async function resolveRecord(
  ctx: SessionContext,
  table: 'quotations' | 'invoices',
  numberColumn: 'quote_no' | 'invoice_no',
  reference: string,
): Promise<Resolved> {
  if (UUID.test(reference)) return { id: reference }
  const what = table === 'quotations' ? 'quotation' : 'invoice'
  const { data, error } = await ctx.supabase.from(table).select('id').eq(numberColumn, reference).limit(2)
  const rows = (data ?? []) as Row[]
  if (error || rows.length === 0) {
    return { error: `No ${what} with the number "${reference}" was found. Search for it (by customer name or number) and call this tool again with its id. Nothing was changed.` }
  }
  if (rows.length > 1) return { error: `More than one ${what} has the number "${reference}". Search and use the id of the right one. Nothing was changed.` }
  return { id: rows[0].id }
}

const resolveQuotation = (ctx: SessionContext, reference: string) => resolveRecord(ctx, 'quotations', 'quote_no', reference)
const resolveInvoice = (ctx: SessionContext, reference: string) => resolveRecord(ctx, 'invoices', 'invoice_no', reference)

// -----------------------------------------------------------------------------
// Customers
// -----------------------------------------------------------------------------

const customerFields = {
  name: z.string().trim().min(2).max(120).describe('Customer or company name in Latin letters.'),
  phone: z.string().trim().min(1).max(40).describe('Phone number exactly as the user gave it. Never invent digits.'),
  email: z.string().trim().max(160),
  address: z.string().trim().max(300),
  city: z.string().trim().max(80),
  state: z.string().trim().max(80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'A PIN code has 6 digits'),
  gst_number: z.string().trim().toUpperCase().regex(/^[0-9A-Z]{15}$/, 'A GSTIN has 15 letters and digits'),
}

const createCustomer = defineTool({
  name: 'create_customer',
  label: 'Creating the customer',
  description:
    'Creates a customer record (someone who is buying; an enquiry that has not bought yet is a lead — use create_lead). Needs a name and a full phone number. If a customer with that phone already exists it is returned instead.',
  schema: z
    .object({
      name: customerFields.name,
      phone: customerFields.phone,
      email: customerFields.email.optional(),
      address: customerFields.address.optional(),
      city: customerFields.city.optional(),
      state: customerFields.state.optional(),
      pincode: customerFields.pincode.optional(),
      gst_number: customerFields.gst_number.optional(),
    })
    .strict(),
  async run(ctx, input) {
    const clean = cleanLeadDraft(input, [], [])
    if (!clean.name) return { error: 'A name is needed. Ask the user for it.' }
    if (!clean.phone) {
      return { error: `"${input.phone}" is not a complete phone number (10 digits needed). Nothing was created. Ask for the full number.` }
    }

    const { data: existing } = await ctx.supabase
      .from('customers')
      .select('id, name, phone, city')
      .ilike('phone', `%${clean.phone.slice(-10)}%`)
      .limit(1)
    const match = ((existing ?? []) as Row[])[0]
    if (match) {
      return {
        created: false,
        already_exists: true,
        message: 'A customer with this phone number already exists. Nothing was created.',
        customer: { name: match.name, phone: match.phone, city: match.city, customer_id: match.id, link: `/customers/${match.id}` },
      }
    }

    const created = await createWalkInCustomer({
      name: clean.name,
      phone: clean.phone,
      email: clean.email,
      city: clean.city,
      state: clean.state,
    })
    if (created.error || !created.data) return { error: `The customer could not be saved: ${created.error ?? 'unknown error'}` }

    const extra: Row = {}
    if (clean.address) extra.address = clean.address
    if (input.pincode) extra.pincode = input.pincode
    if (input.gst_number) extra.gst_number = input.gst_number
    let warning: string | undefined
    if (Object.keys(extra).length > 0) {
      const more = await updateCustomer(created.data.id, extra)
      if (more.error) warning = `Saved, but address / PIN / GSTIN could not be added: ${more.error}`
    }
    revalidatePath('/customers')

    return {
      created: true,
      warning,
      customer: {
        name: created.data.name,
        phone: clean.phone,
        city: clean.city ?? null,
        customer_id: created.data.id,
        link: `/customers/${created.data.id}`,
        create_quotation_link: `/quotations/new?customerId=${created.data.id}`,
      },
    }
  },
})

const updateCustomerTool = defineTool({
  name: 'update_customer',
  label: 'Updating the customer',
  description:
    'Changes details of an existing customer: name, phone, e-mail, address, city, state, PIN code, GSTIN. Give only the fields that change. Needs the customer_id from search_customers.',
  schema: z
    .object({
      customer_id: idField('customer_id'),
      name: customerFields.name.optional(),
      phone: customerFields.phone.optional(),
      email: customerFields.email.optional(),
      address: customerFields.address.optional(),
      city: customerFields.city.optional(),
      state: customerFields.state.optional(),
      pincode: customerFields.pincode.optional(),
      gst_number: customerFields.gst_number.optional(),
    })
    .strict(),
  async run(_ctx, input) {
    const { customer_id, ...fields } = input
    const changes: Row = {}
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) changes[key] = value
    }
    if (changes.phone !== undefined) {
      const phone = cleanLeadDraft({ phone: changes.phone }, [], []).phone
      if (!phone) return { error: `"${changes.phone}" is not a complete phone number. Nothing was changed.` }
      changes.phone = phone
    }
    if (Object.keys(changes).length === 0) return { error: 'Nothing to change was given.' }

    const result = await updateCustomer(customer_id, changes)
    if (result.error || !result.data) return { error: `The customer could not be updated: ${result.error ?? 'not found'}` }
    revalidatePath('/customers')
    revalidatePath(`/customers/${customer_id}`)

    return {
      updated: true,
      changed: Object.keys(changes),
      customer: { name: result.data.name, phone: result.data.phone, customer_id, link: `/customers/${customer_id}` },
    }
  },
})

// -----------------------------------------------------------------------------
// Quotations
// -----------------------------------------------------------------------------

const itemSchema = z
  .object({
    product_id: z
      .string()
      .uuid()
      .optional()
      .describe('product_id from search_products for a catalogue product. Leave out only for a custom item that is not in the catalogue.'),
    name: z.string().trim().min(1).max(200).optional().describe('Name of a custom item (required when there is no product_id).'),
    description: z.string().trim().max(500).optional().describe('Size, colour, material and similar, if the user gave them.'),
    qty: z.number().int().min(1).max(10000).describe('Quantity.'),
    unit_price: z
      .number()
      .positive()
      .max(1e9)
      .optional()
      .describe('Price of one piece before GST. Leave out to use the catalogue price; required for a custom item. Never guess a price.'),
    discount_pct: z.number().min(0).max(100).optional().describe('Discount % on this line, only if the user asked for one.'),
    gst_pct: z.number().min(0).max(100).optional().describe('GST %, only if the user stated it. Otherwise the product\'s own rate (18 for custom items).'),
  })
  .strict()

type ItemInput = z.output<typeof itemSchema>

/** Turns what the model asked for into the rows the quotation form would send. */
async function buildItems(
  ctx: SessionContext,
  items: ItemInput[],
): Promise<{ items: QuotationItemInput[]; error?: undefined } | { error: string; items?: undefined }> {
  const productIds = [...new Set(items.map((item) => item.product_id).filter((id): id is string => !!id))]
  const products = new Map<string, Row>()
  if (productIds.length > 0) {
    const { data, error } = await ctx.supabase
      .from('products')
      .select('id, sku, name, price, gst_pct, image_url, description')
      .in('id', productIds)
    if (error) return { error: `Products could not be read: ${error.message}` }
    for (const product of (data ?? []) as Row[]) products.set(product.id, product)
  }

  const built: QuotationItemInput[] = []
  for (const [index, item] of items.entries()) {
    const line = index + 1
    if (item.product_id) {
      const product = products.get(item.product_id)
      if (!product) return { error: `Item ${line}: that product was not found. Use search_products and pass its product_id.` }
      built.push({
        product_id: product.id,
        is_custom: false,
        custom_description: item.description ?? '',
        name: product.name,
        sku: product.sku ?? undefined,
        image_url: product.image_url || undefined,
        qty: item.qty,
        unit_price: item.unit_price ?? Number(product.price),
        discount_pct: item.discount_pct ?? 0,
        gst_pct: item.gst_pct ?? Number(product.gst_pct ?? 18),
      })
    } else {
      if (!item.name) return { error: `Item ${line}: give a product_id, or a name for a custom item.` }
      if (item.unit_price === undefined) {
        return { error: `Item ${line} ("${item.name}") is a custom item and has no price. Ask the user for its price; nothing was saved.` }
      }
      built.push({
        product_id: null,
        is_custom: true,
        custom_description: item.description ?? '',
        name: item.name,
        qty: item.qty,
        unit_price: item.unit_price,
        discount_pct: item.discount_pct ?? 0,
        gst_pct: item.gst_pct ?? 18,
      })
    }
  }
  return { items: built }
}

function describeLines(items: Row[]) {
  return items.map((item, index) => ({
    line: index + 1,
    name: item.name,
    description: item.custom_description || undefined,
    qty: item.qty,
    unit_price: money(item.unit_price),
    discount_pct: Number(item.discount_pct ?? 0),
    gst_pct: Number(item.gst_pct ?? 0),
    line_total: item.line_total != null ? money(item.line_total) : undefined,
  }))
}

async function readQuotation(ctx: SessionContext, id: string): Promise<Row | null> {
  const { data } = await ctx.supabase
    .from('quotations')
    .select('*, lead:leads(name, phone), customer:customers(name, phone), items:quotation_items(*)')
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  const quotation = data as Row
  quotation.items = ((quotation.items ?? []) as Row[]).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  return quotation
}

function describeQuotation(quotation: Row) {
  return {
    number: quotationLabel(quotation as { id: string; quote_no?: string | null }),
    stage: quotation.stage,
    for: quotation.customer?.name ?? quotation.lead?.name ?? null,
    lines: describeLines(quotation.items ?? []),
    freight_charges: money(quotation.freight_charges),
    extra_charges: money(quotation.extra_charges),
    discount_total: money(quotation.discount_total),
    gst_total: money(quotation.gst_total),
    grand_total: money(quotation.grand_total),
    notes: quotation.notes ?? null,
    quotation_id: quotation.id,
    link: `/quotations/${quotation.id}`,
  }
}

const getQuotation = defineTool({
  name: 'get_quotation',
  label: 'Opening the quotation',
  description:
    'Reads one quotation in full: every line with its line number, quantity, price and discount, the charges and totals. Call it before update_quotation so that line numbers are right.',
  schema: z.object({ quotation_id: numberOrIdField('quotation_id', '57/26-27') }).strict(),
  async run(ctx, input) {
    const found = await resolveQuotation(ctx, input.quotation_id)
    if (found.error !== undefined) return { error: found.error }
    const quotation = await readQuotation(ctx, found.id)
    if (!quotation) return { error: 'Quotation not found (or it is not one you can see).' }
    return { quotation: describeQuotation(quotation) }
  },
})

const createQuotationTool = defineTool({
  name: 'create_quotation',
  label: 'Preparing the quotation',
  description:
    'Creates a quotation for a lead or a customer with the items the user listed. Find the lead / customer and every product first (search_leads or search_customers, search_products) and pass their ids. It is saved as a Draft so the user can check it, unless finalize is true. Prices come from the catalogue unless the user gave one.',
  schema: z
    .object({
      lead_id: z.string().uuid().optional().describe('lead_id, when the quotation is for a lead.'),
      customer_id: z.string().uuid().optional().describe('customer_id, when it is for an existing customer. Give lead_id or customer_id, not both.'),
      items: z.array(itemSchema).min(1).max(40),
      notes: z.string().trim().max(1000).optional().describe('Note printed on the quotation, only if the user asked for one.'),
      freight_charges: z.number().min(0).max(1e8).optional().describe('Freight / transport in rupees, if mentioned.'),
      extra_charges: z.number().min(0).max(1e8).optional().describe('Packing, loading or installation in rupees, if mentioned.'),
      finalize: z
        .boolean()
        .optional()
        .describe('true only when the user clearly said to finalise / send / confirm it now. Otherwise leave out: it is saved as a Draft.'),
    })
    .strict(),
  async run(ctx, input) {
    if (!input.lead_id === !input.customer_id) {
      return { error: 'Give exactly one of lead_id or customer_id. Search for the lead or customer first; if there is none, create the lead.' }
    }
    const built = await buildItems(ctx, input.items)
    if (built.error !== undefined) return { error: built.error }

    const result = await createQuotation({
      lead_id: input.lead_id ?? null,
      customer_id: input.customer_id ?? null,
      items: built.items,
      notes: input.notes,
      freight_charges: input.freight_charges,
      extra_charges: input.extra_charges,
      asDraft: !input.finalize,
    })
    if (result.error || !result.data) return { error: `The quotation could not be saved: ${result.error ?? 'unknown error'}` }

    const saved = await readQuotation(ctx, result.data.id)
    const stage = (saved?.stage ?? result.data.stage) as string
    return {
      created: true,
      saved_as: stage,
      next_step:
        stage === 'Draft'
          ? 'Saved as a draft. The user opens it to check and send it.'
          : stage === 'Pending Approval'
            ? 'The discount (counting prices below the catalogue) is above this user\'s limit, so it is waiting for approval.'
            : 'Finalised. It can be sent to the customer from its page.',
      quotation: saved ? describeQuotation(saved) : { quotation_id: result.data.id, link: `/quotations/${result.data.id}` },
    }
  },
})

const updateQuotationTool = defineTool({
  name: 'update_quotation',
  label: 'Updating the quotation',
  description:
    'Changes an existing quotation: add items, change the quantity / price / discount of a line, remove lines, or change notes, freight and extra charges. Line numbers come from get_quotation — call that first. Lines that are not mentioned stay as they are.',
  schema: z
    .object({
      quotation_id: numberOrIdField('quotation_id', '57/26-27'),
      add_items: z.array(itemSchema).max(40).optional(),
      change_lines: z
        .array(
          z
            .object({
              line: z.number().int().min(1).describe('Line number from get_quotation.'),
              qty: z.number().int().min(1).max(10000).optional(),
              unit_price: z.number().positive().max(1e9).optional(),
              discount_pct: z.number().min(0).max(100).optional(),
              description: z.string().trim().max(500).optional(),
            })
            .strict(),
        )
        .max(40)
        .optional(),
      remove_lines: z.array(z.number().int().min(1)).max(40).optional().describe('Line numbers to remove.'),
      notes: z.string().trim().max(1000).optional(),
      freight_charges: z.number().min(0).max(1e8).optional(),
      extra_charges: z.number().min(0).max(1e8).optional(),
    })
    .strict(),
  async run(ctx, input) {
    const found = await resolveQuotation(ctx, input.quotation_id)
    if (found.error !== undefined) return { error: found.error }
    const quotationId = found.id
    const quotation = await readQuotation(ctx, quotationId)
    if (!quotation) return { error: 'Quotation not found (or it is not one you can see).' }
    const existing = quotation.items as Row[]

    const lineNumbers = [...(input.change_lines ?? []).map((change) => change.line), ...(input.remove_lines ?? [])]
    const badLine = lineNumbers.find((line) => line > existing.length)
    if (badLine) return { error: `There is no line ${badLine}; the quotation has ${existing.length} line(s). Call get_quotation and use its line numbers.` }

    const removed = new Set(input.remove_lines ?? [])
    const changes = new Map((input.change_lines ?? []).map((change) => [change.line, change]))

    const items: QuotationItemInput[] = []
    existing.forEach((item, index) => {
      const line = index + 1
      if (removed.has(line)) return
      const change = changes.get(line)
      items.push({
        product_id: item.product_id ?? null,
        is_custom: !!item.is_custom,
        custom_description: change?.description ?? item.custom_description ?? '',
        name: item.name,
        sku: item.sku ?? undefined,
        image_url: item.image_url || undefined,
        qty: change?.qty ?? item.qty,
        unit_price: change?.unit_price ?? Number(item.unit_price),
        discount_pct: change?.discount_pct ?? Number(item.discount_pct ?? 0),
        gst_pct: Number(item.gst_pct ?? 18),
      })
    })

    if (input.add_items?.length) {
      const built = await buildItems(ctx, input.add_items)
      if (built.error !== undefined) return { error: built.error }
      items.push(...built.items)
    }
    if (items.length === 0) return { error: 'A quotation needs at least one item. Nothing was changed.' }

    // Everything that is not being changed is passed back as it is, so nothing is reset.
    const result = await updateQuotationFull(quotationId, {
      items,
      notes: input.notes !== undefined ? input.notes : (quotation.notes ?? null),
      freight_charges: input.freight_charges ?? Number(quotation.freight_charges ?? 0),
      extra_charges: input.extra_charges ?? Number(quotation.extra_charges ?? 0),
      extra_charges_gst_pct: Number(quotation.extra_charges_gst_pct ?? 0),
      tax_type: quotation.tax_type ?? null,
      terms: quotation.terms ?? null,
    })
    if (result.error) return { error: `The quotation could not be changed: ${result.error}` }

    const saved = await readQuotation(ctx, quotationId)
    return {
      updated: true,
      note: result.needsApproval ? 'The discount (counting prices below the catalogue) is above this user\'s limit, so the quotation went back to Pending Approval.' : undefined,
      quotation: saved ? describeQuotation(saved) : { quotation_id: quotationId },
    }
  },
})

const quotationAction = defineTool({
  name: 'quotation_action',
  label: 'Updating the quotation',
  description:
    'Approves or rejects a quotation that is waiting for approval (managers and admins), cancels a quotation the customer is not going ahead with (it is closed), or converts a Sent quotation into an invoice (the order is confirmed: an invoice number is issued and its stock goes down). Only when the user clearly asked for exactly this on one specific quotation.',
  schema: z
    .object({
      quotation_id: numberOrIdField('quotation_id', '57/26-27'),
      action: z.enum(['approve', 'reject', 'cancel', 'convert_to_invoice']),
      reason: z.string().trim().min(2).max(300).optional().describe('Why it is rejected (needed for reject) or cancelled (optional).'),
    })
    .strict(),
  async run(ctx, input) {
    const found = await resolveQuotation(ctx, input.quotation_id)
    if (found.error !== undefined) return { error: found.error }
    const quotationId = found.id
    if (input.action === 'approve') {
      const result = await approveQuotation(quotationId)
      if (result.error) return { error: `Not approved: ${result.error}` }
      return { done: 'approved', quotation_id: quotationId, link: `/quotations/${quotationId}` }
    }
    if (input.action === 'reject') {
      if (!input.reason) return { error: 'A reason is needed to reject. Ask the user for it.' }
      const result = await rejectQuotation(quotationId, input.reason)
      if (result.error) return { error: `Not rejected: ${result.error}` }
      return { done: 'rejected', quotation_id: quotationId, link: `/quotations/${quotationId}` }
    }
    if (input.action === 'cancel') {
      const result = await cancelQuotation(quotationId, input.reason)
      if (result.error) return { error: `Not cancelled: ${result.error}` }
      return { done: 'cancelled', units_back_in_stock: result.released ?? 0, quotation_id: quotationId, link: `/quotations/${quotationId}` }
    }
    const result = await convertToInvoice(quotationId)
    if (result.error || !result.data) return { error: `No invoice was made: ${result.error ?? 'unknown error'}` }
    const invoice = result.data as Row
    return {
      done: 'converted to invoice',
      quotation: { quotation_id: quotationId, link: `/quotations/${quotationId}` },
      invoice: {
        invoice_no: invoice.invoice_no,
        grand_total: money(invoice.grand_total),
        payment_status: invoice.payment_status,
        invoice_id: invoice.id,
        link: `/invoices/${invoice.id}`,
      },
    }
  },
})

// -----------------------------------------------------------------------------
// Invoices: payment and delivery
// -----------------------------------------------------------------------------

const updateInvoice = defineTool({
  name: 'update_invoice',
  label: 'Updating the invoice',
  description:
    'Records payment and delivery on an invoice: payment status (Pending / Partially Paid / Paid), payment mode and reference, delivery status, expected delivery date, delivery note. Give only what changes. Needs the invoice_id from search_invoices or get_deliveries.',
  schema: z
    .object({
      invoice_id: numberOrIdField('invoice_id', 'JB/2026/1042'),
      payment_status: z.enum(PAYMENT_STATUSES).optional(),
      payment_mode: z.enum(PAYMENT_MODES).optional(),
      payment_reference: z.string().trim().max(120).optional().describe('UPI / cheque / transaction reference, if the user gave one.'),
      delivery_status: z.enum(DELIVERY_STATUSES).optional(),
      expected_delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional().describe('New delivery date, YYYY-MM-DD.'),
      delivery_notes: z.string().trim().max(500).optional(),
    })
    .strict(),
  async run(ctx, input) {
    const found = await resolveInvoice(ctx, input.invoice_id)
    if (found.error !== undefined) return { error: found.error }
    const invoiceId = found.id
    const done: string[] = []

    const payment: Row = {}
    if (input.payment_status !== undefined) payment.payment_status = input.payment_status
    if (input.payment_mode !== undefined) payment.payment_mode = input.payment_mode
    if (input.payment_reference !== undefined) payment.payment_reference = input.payment_reference

    const delivery: Row = {}
    if (input.delivery_status !== undefined) delivery.delivery_status = input.delivery_status
    if (input.expected_delivery_date !== undefined) delivery.expected_delivery_date = input.expected_delivery_date
    if (input.delivery_notes !== undefined) delivery.delivery_notes = input.delivery_notes

    if (Object.keys(payment).length === 0 && Object.keys(delivery).length === 0) {
      return { error: 'Nothing to change was given.' }
    }

    if (Object.keys(payment).length > 0) {
      // `.select()` makes a silent refusal visible: no row back means not allowed.
      const { data, error } = await ctx.supabase.from('invoices').update(payment).eq('id', invoiceId).select('id')
      if (error) return { error: `The payment could not be saved: ${error.message}` }
      if (!data || data.length === 0) return { error: 'Invoice not found, or you are not allowed to change it. Nothing was saved.' }
      done.push(...Object.entries(payment).map(([key, value]) => `${key.replace(/_/g, ' ')} → ${value}`))
    }

    if (Object.keys(delivery).length > 0) {
      const result = await updateDelivery(invoiceId, delivery)
      if (result.error) return { error: `The delivery could not be saved: ${result.error}`, done }
      done.push(...Object.entries(delivery).map(([key, value]) => `${key.replace(/_/g, ' ')} → ${value}`))
    }

    revalidatePath('/invoices')
    revalidatePath(`/invoices/${invoiceId}`)
    revalidatePath('/deliveries')
    revalidatePath('/dashboard')

    const { data: invoice } = await ctx.supabase
      .from('invoices')
      .select('invoice_no, payment_status, grand_total')
      .eq('id', invoiceId)
      .maybeSingle()

    return {
      updated: true,
      done,
      invoice: {
        invoice_no: (invoice as Row | null)?.invoice_no ?? null,
        payment_status: (invoice as Row | null)?.payment_status ?? null,
        grand_total: money((invoice as Row | null)?.grand_total),
        invoice_id: invoiceId,
        link: `/invoices/${invoiceId}`,
      },
    }
  },
})

// -----------------------------------------------------------------------------
// Products and stock
// -----------------------------------------------------------------------------

const createProductTool = defineTool({
  name: 'create_product',
  label: 'Adding the product',
  description:
    'Adds a product to the catalogue / inventory. Needs a name, a category and a selling price; the SKU is generated. Check with search_products first that it is not already there.',
  schema: z
    .object({
      name: z.string().trim().min(2).max(200),
      category: categoryField.describe('One of the categories in "Lists of this shop".'),
      subcategory: z.string().trim().max(60).optional().describe('One of that category\'s subcategories, if the user said which.'),
      price: z.number().positive().max(1e9).describe('Selling price of one piece before GST, in rupees.'),
      cost: z.number().min(0).max(1e9).optional().describe('Cost price, only if the user stated it.'),
      gst_pct: z.number().min(0).max(100).optional().describe('GST %, only if the user said it. The category has its own starting rate.'),
      stock: z.number().int().min(0).max(1e6).optional().describe('Pieces in stock now, default 0.'),
      hsn_code: z.string().trim().regex(/^\d{4,8}$/, 'An HSN code has 4 to 8 digits').optional(),
      description: z.string().trim().max(1000).optional().describe('Size, material, colour and similar.'),
    })
    .strict(),
  async run(_ctx, input) {
    const found = findCategory(await getLists(), input.category)
    if (found.error !== undefined) return { error: found.error }
    const { category } = found
    const sku = await generateNextSku(category.name)
    const result = await createProduct({
      sku,
      barcode: null,
      hsn_code: input.hsn_code ?? null,
      name: input.name,
      category: category.name,
      subcategory: input.subcategory ? findSubcategory(category, input.subcategory) : null,
      family: null,
      type: 'existing',
      cost: input.cost ?? null,
      price: input.price,
      gst_pct: input.gst_pct ?? category.gst,
      margin_pct: null,
      stock: input.stock ?? 0,
      reorder_level: 5,
      image_url: null,
      description: input.description ?? null,
      metadata: null,
    })
    if (result.error || !result.data) return { error: `The product could not be saved: ${result.error ?? 'unknown error'}` }
    const product = result.data
    return {
      created: true,
      product: {
        name: product.name,
        sku: product.sku,
        category: product.category,
        price: money(product.price),
        gst_pct: product.gst_pct,
        stock: product.stock,
        product_id: product.id,
        link: `/inventory/${product.id}`,
      },
    }
  },
})

const updateProductTool = defineTool({
  name: 'update_product',
  label: 'Updating the product',
  description:
    'Changes a product: name, price, GST %, description, HSN code, category, subcategory, reorder level; and / or its stock — stock_change adds or removes pieces (+5, -2), stock_set_to sets the exact count. Managers and admins only. Needs the product_id from search_products.',
  schema: z
    .object({
      product_id: idField('product_id'),
      name: z.string().trim().min(2).max(200).optional(),
      price: z.number().positive().max(1e9).optional(),
      gst_pct: z.number().min(0).max(100).optional(),
      description: z.string().trim().max(1000).optional(),
      hsn_code: z.string().trim().regex(/^\d{4,8}$/).optional(),
      category: categoryField.optional().describe('One of the categories in "Lists of this shop".'),
      subcategory: z.string().trim().max(60).optional().describe('One of that category\'s subcategories.'),
      reorder_level: z.number().int().min(0).max(1e6).optional(),
      stock_change: z.number().int().min(-1e6).max(1e6).optional().describe('Pieces to add (positive) or remove (negative).'),
      stock_set_to: z.number().int().min(0).max(1e6).optional().describe('Exact stock count after a physical count.'),
      stock_reason: z.string().trim().max(200).optional().describe('Why the stock changes, if the user said.'),
    })
    .strict(),
  async run(ctx, input) {
    if (ctx.profile.role === 'salesperson') {
      return { error: 'Only a manager or an admin can change products and stock. Nothing was changed.' }
    }
    const { data: current } = await ctx.supabase
      .from('products')
      .select('id, name, category, stock')
      .eq('id', input.product_id)
      .maybeSingle()
    if (!current) return { error: 'Product not found.' }
    const product = current as Row
    const done: string[] = []

    const details: Row = {}
    for (const key of ['name', 'price', 'gst_pct', 'description', 'hsn_code', 'category', 'subcategory', 'reorder_level'] as const) {
      if (input[key] !== undefined) details[key] = input[key]
    }
    if (input.category !== undefined || input.subcategory !== undefined) {
      const lists = await getLists()
      if (input.category !== undefined) {
        const found = findCategory(lists, input.category)
        if (found.error !== undefined) return { error: found.error }
        details.category = found.category.name
        // A subcategory of the old category would be wrong in the new one.
        if (input.subcategory === undefined && found.category.name !== product.category) details.subcategory = null
      }
      const category = lists.categories.find((entry) => entry.name === (details.category ?? product.category))
      if (input.subcategory !== undefined && category) details.subcategory = findSubcategory(category, input.subcategory)
    }
    if (Object.keys(details).length > 0) {
      const result = await updateProduct(input.product_id, details)
      if (result.error) return { error: `The product could not be changed: ${result.error}` }
      done.push(...Object.entries(details).map(([key, value]) => `${key.replace(/_/g, ' ')} → ${value ?? 'empty'}`))
    }

    const delta =
      input.stock_set_to !== undefined ? input.stock_set_to - Number(product.stock ?? 0) : (input.stock_change ?? 0)
    let stock = Number(product.stock ?? 0)
    if (delta !== 0) {
      const result = await adjustStock(input.product_id, delta, input.stock_reason ?? 'Adjusted through the assistant')
      if (result.error || !result.data) return { error: `The stock could not be changed: ${result.error ?? 'unknown error'}`, done }
      done.push(`stock ${stock} → ${result.data.stock}`)
      stock = result.data.stock
    }

    if (done.length === 0) return { error: 'Nothing to change was given.' }
    return {
      updated: true,
      done,
      product: { name: input.name ?? product.name, stock, product_id: input.product_id, link: `/inventory/${input.product_id}` },
    }
  },
})

// -----------------------------------------------------------------------------
// WhatsApp
// -----------------------------------------------------------------------------

const sendOnWhatsapp = defineTool({
  name: 'send_on_whatsapp',
  label: 'Preparing the WhatsApp message',
  description:
    'Prepares a quotation or an invoice to be sent to the customer on WhatsApp. Returns a link for the user to tap: it opens the customer\'s WhatsApp chat with the message and the customer\'s link to the document already typed, and the user presses send. You cannot send the message yourself. The number is the one on record; to send to another number, change the lead\'s or customer\'s phone first.',
  schema: z
    .object({
      kind: z.enum(['quotation', 'invoice']),
      document: numberOrIdField('quotation_id / invoice_id', '3/26-27'),
      gst: z
        .enum(['included', 'extra', 'inclusive'])
        .optional()
        .describe('Quotations only, and only when the user asks for it: how GST is written. included = GST amounts shown, extra = "GST Extra", inclusive = "GST Inclusive" (GST already inside the prices).'),
    })
    .strict(),
  async run(ctx, input) {
    const found = input.kind === 'quotation' ? await resolveQuotation(ctx, input.document) : await resolveInvoice(ctx, input.document)
    if (found.error !== undefined) return { error: found.error }
    const target = await readSendTarget(ctx.supabase, input.kind, found.id)
    if (!target) return { error: `That ${input.kind} was not found (or it is not one you can see).` }
    if (!target.sharePath) return { error: 'Customer links are switched off on this server, so it cannot be sent on WhatsApp from here.' }

    return {
      ready: true,
      whatsapp_link: sendPath(input.kind, found.id, input.gst ?? null),
      [input.kind]: target.number,
      customer: target.customerName,
      to: target.whatsappTo
        ? `${displayWhatsappNumber(target.whatsappTo)} (from the ${target.phoneFrom})`
        : 'No usable mobile number is on record: WhatsApp will ask which chat to send it to.',
      status: target.status,
      note:
        target.status === 'Draft' || target.status === 'Pending Approval'
          ? `This quotation is still "${target.status}" in the CRM; the customer will see it as it is now.`
          : undefined,
      how_to_reply:
        'Reply in the user\'s language. Put the link on a line of its own, written as [Send on WhatsApp](<whatsapp_link>), and on the next line who and which number it goes to. Say that tapping it opens the chat with the message typed and they only press send. Never say it has been sent.',
    }
  },
})

export const WRITE_TOOLS = [
  createCustomer,
  updateCustomerTool,
  getQuotation,
  createQuotationTool,
  updateQuotationTool,
  quotationAction,
  updateInvoice,
  createProductTool,
  updateProductTool,
  sendOnWhatsapp,
] as const
