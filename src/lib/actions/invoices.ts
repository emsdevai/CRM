'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import type { Invoice, InvoiceWithItems, PaymentStatus } from '@/lib/types/database'
import { getCurrentUserProfile, getRequestUser, isMissingColumnError } from '@/lib/server/context'
import { computeDocumentTotals, documentExtraColumns, EXTRAS_SETUP_MESSAGE } from '@/lib/document-totals'
import { findDeletedProducts, findStockShortfalls, keepStockForInvoice, readInvoiceStockLines, returnStock, saleDb, shortfallMessage, syncQuotationHold, takeStockForInvoice } from '@/lib/server/stock'
import { sameQuantities, unitsAlreadySold } from '@/lib/stock'
import { invoiceDiscountError, type DiscountLine } from '@/lib/quotation-rules'
import { getDiscountRule } from '@/lib/actions/quotations'
import { withCataloguePrices } from '@/lib/server/catalogue-prices'

// ---------------------------------------------------------------------------
// READ
// ---------------------------------------------------------------------------

export async function getInvoices(filters: {
  paymentStatus?: string
  search?: string
  page?: number
  pageSize?: number
}) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: [], count: 0, error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'
    const page = filters.page ?? 1
    const pageSize = filters.pageSize ?? 20
    const from = (page - 1) * pageSize
    const to = from + pageSize - 1

    let query = supabase
      .from('invoices')
      .select(
        `
        *,
        customer:customers(id, name, customer_number, phone),
        salesperson:profiles!invoices_salesperson_id_fkey(id, name),
        items:invoice_items(id)
      `,
        { count: 'exact' },
      )
      .order('invoice_date', { ascending: false })
      .range(from, to)

    // Role scoping
    if (role === 'salesperson') {
      query = query.eq('salesperson_id', user.id)
    } else if (role === 'manager') {
      const { data: team } = await supabase
        .from('profiles')
        .select('id')
        .or(`id.eq.${user.id},manager_id.eq.${user.id}`)
      const ids = team?.map((p) => p.id) ?? [user.id]
      query = query.in('salesperson_id', ids)
    }

    if (filters.paymentStatus && filters.paymentStatus !== 'all') {
      query = query.eq('payment_status', filters.paymentStatus)
    }
    if (filters.search) {
      query = query.ilike('invoice_no', `%${filters.search}%`)
    }

    const { data, count, error } = await query
    if (error) return { data: [], count: 0, error: error.message }

    return { data: data ?? [], count: count ?? 0, error: null }
  } catch {
    return { data: [], count: 0, error: 'Unexpected error' }
  }
}

export async function getInvoiceById(id: string): Promise<{
  data: InvoiceWithItems | null
  error: string | null
}> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: null, error: 'Unauthorized' }

    const { data, error } = await supabase
      .from('invoices')
      .select(
        `
        *,
        items:invoice_items(*, product:products(id, hsn_code, description)),
        customer:customers(id, name, customer_number, phone, email, address, city, state, gst_number, pincode),
        salesperson:profiles!invoices_salesperson_id_fkey(id, name, phone),
        quotation:quotations(*)
      `,
      )
      .eq('id', id)
      .single()

    if (error) return { data: null, error: error.message }
    return { data: data as InvoiceWithItems, error: null }
  } catch {
    return { data: null, error: 'Unexpected error' }
  }
}

export async function getInvoiceStats() {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: null, error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'
    let query = supabase.from('invoices').select('grand_total, payment_status')

    if (role === 'salesperson') {
      query = query.eq('salesperson_id', user.id)
    } else if (role === 'manager') {
      const { data: team } = await supabase
        .from('profiles')
        .select('id')
        .or(`id.eq.${user.id},manager_id.eq.${user.id}`)
      const ids = team?.map((p) => p.id) ?? [user.id]
      query = query.in('salesperson_id', ids)
    }

    const { data: invoices, error } = await query
    if (error) return { data: null, error: error.message }

    const stats = {
      total_revenue: 0,
      paid: 0,
      partially_paid: 0,
      pending: 0,
      count: invoices?.length ?? 0,
    }

    for (const inv of invoices ?? []) {
      stats.total_revenue += inv.grand_total ?? 0
      if (inv.payment_status === 'Paid') stats.paid++
      else if (inv.payment_status === 'Partially Paid') stats.partially_paid++
      else stats.pending++
    }

    return { data: stats, error: null }
  } catch {
    return { data: null, error: 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// UPDATE — admin full edit
// ---------------------------------------------------------------------------

export interface InvoiceItemInput {
  product_id?: string | null
  /** The description shown under the product name on the invoice. */
  custom_description?: string | null
  name: string
  sku?: string | null
  image_url?: string | null
  qty: number
  unit_price: number
  discount_pct: number
  gst_pct: number
}

export async function updateInvoiceFull(
  id: string,
  input: {
    customer_id?: string | null
    invoice_date?: string
    notes?: string | null
    freight_charges?: number
    extra_charges?: number
    extra_charges_gst_pct?: number
    tax_type?: 'intra' | 'inter' | null
    terms?: string | null
    payment_method?: string | null
    payment_card_type?: string | null
    card_surcharge_pct?: number
    payment_reference?: string | null
    payment_meta?: Record<string, string> | null
    billed_to?: Record<string, string> | null
    shipped_to?: Record<string, string> | null
    items: InvoiceItemInput[]
  },
): Promise<{ error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    // All authenticated users can update invoice details; only admin can delete
    if (!profile) return { error: 'Unauthorized' }

    const deleted = await findDeletedProducts(supabase, input.items)
    if (deleted) return { error: deleted }

    // Recalculate totals
    const calculated = input.items.map((item) => {
      const lineBase = item.qty * item.unit_price
      const lineDiscount = lineBase * (item.discount_pct / 100)
      const taxable = lineBase - lineDiscount
      const gstAmt = taxable * (item.gst_pct / 100)
      return { ...item, lineBase, lineDiscount, taxable, gstAmt, lineTotal: taxable + gstAmt }
    })

    // Anything this call does not mention keeps the value already on the invoice,
    // so saving only the payment details cannot drop the freight or extra charges
    // out of the grand total.
    const { data: current, error: readErr } = await supabase.from('invoices').select('*').eq('id', id).maybeSingle()
    if (readErr) return { error: readErr.message }
    if (!current) return { error: 'Invoice not found' }
    const stored = current as Record<string, any>

    // Discount limits hold here too, or an approved quotation could be given any
    // discount once it is an invoice.
    const { data: oldLines, error: oldLinesErr } = await supabase
      .from('invoice_items')
      .select('product_id, name, qty, unit_price, discount_pct')
      .eq('invoice_id', id)
    if (oldLinesErr) return { error: oldLinesErr.message }
    const discountErr = invoiceDiscountError(
      { role: profile.role, rule: await getDiscountRule(profile.role) },
      (oldLines ?? []) as DiscountLine[],
      await withCataloguePrices(supabase, input.items),
    )
    if (discountErr) return { error: discountErr }

    const extrasTouched =
      input.extra_charges !== undefined || input.extra_charges_gst_pct !== undefined ||
      input.tax_type !== undefined || input.terms !== undefined
    const extraInput = {
      extra_charges: input.extra_charges ?? Number(stored.extra_charges ?? 0),
      extra_charges_gst_pct: input.extra_charges_gst_pct ?? Number(stored.extra_charges_gst_pct ?? 0),
      tax_type: input.tax_type !== undefined ? input.tax_type : (stored.tax_type ?? null),
      terms: input.terms !== undefined ? input.terms : (stored.terms ?? null),
    }

    const docTotals = computeDocumentTotals({
      items: input.items,
      extraCharges: extraInput.extra_charges,
      extraChargesGstPct: extraInput.extra_charges_gst_pct,
      freight: input.freight_charges ?? Number(stored.freight_charges ?? 0),
    })
    const subtotal       = docTotals.gross
    const discountTotal  = docTotals.discount
    const freightCharges = docTotals.freight
    // Card surcharge: flat % of the bill (items + extra charges + GST + freight), then 18% GST on the card fee
    const surchargePct   = input.card_surcharge_pct ?? Number(stored.card_surcharge_pct ?? 0)
    const surchargeBase  = surchargePct > 0 ? docTotals.grandTotal * surchargePct / 100 : 0
    const surchargeGst   = surchargeBase > 0 ? Math.round(surchargeBase * 18) / 100 : 0
    const gstTotal       = docTotals.gst  // items + extra charges; card surcharge GST lives in grand_total only
    const grandTotal     = docTotals.grandTotal + surchargeBase + surchargeGst
    const extras = documentExtraColumns(extraInput, docTotals)

    // Update invoice header
    // Stock check before anything is written: what this invoice has already
    // sold counts as available, so only extra units need stock.
    const invoiceHeld = await readInvoiceStockLines(supabase, id)
    const shortfalls = await findStockShortfalls(
      supabase,
      calculated,
      unitsAlreadySold(invoiceHeld),
    )
    if (shortfalls.length > 0) return { error: shortfallMessage(shortfalls) }

    const headerUpdate: Record<string, unknown> = {
      subtotal, discount_total: discountTotal, gst_total: gstTotal, grand_total: grandTotal,
    }
    if (input.customer_id        !== undefined) headerUpdate.customer_id        = input.customer_id
    if (input.invoice_date)                     headerUpdate.invoice_date        = input.invoice_date
    if (input.freight_charges    !== undefined) headerUpdate.freight_charges     = freightCharges
    if (input.payment_method     !== undefined) headerUpdate.payment_method      = input.payment_method
    if (input.payment_card_type  !== undefined) headerUpdate.payment_card_type   = input.payment_card_type
    if (input.card_surcharge_pct !== undefined) headerUpdate.card_surcharge_pct  = surchargePct
    if (input.payment_reference  !== undefined) headerUpdate.payment_reference   = input.payment_reference
    if (input.payment_meta       !== undefined) headerUpdate.payment_meta        = input.payment_meta ?? {}
    if (input.billed_to          !== undefined) headerUpdate.billed_to           = input.billed_to
    if (input.shipped_to         !== undefined) headerUpdate.shipped_to          = input.shipped_to

    let { error: invErr } = await supabase
      .from('invoices')
      .update(extrasTouched ? { ...headerUpdate, ...extras.columns } : headerUpdate)
      .eq('id', id)
    // Migration 0017 not run yet: carry on without its columns if none was used.
    if (invErr && extrasTouched && isMissingColumnError(invErr)) {
      if (extras.used) return { error: EXTRAS_SETUP_MESSAGE }
      ;({ error: invErr } = await supabase.from('invoices').update(headerUpdate).eq('id', id))
    }
    if (invErr) return { error: invErr.message }

    // What the invoice holds from stock now, before its lines are rewritten.
    const linesBefore = await readInvoiceStockLines(supabase, id)

    // Replace line items
    await supabase.from('invoice_items').delete().eq('invoice_id', id)

    if (calculated.length > 0) {
      const rows = calculated.map((item) => ({
        invoice_id: id,
        product_id: item.product_id ?? null,
        name: item.name,
        sku: item.sku ?? '',
        image_url: item.image_url ?? null,
        qty: item.qty,
        unit_price: item.unit_price,
        discount_pct: item.discount_pct,
        gst_pct: item.gst_pct,
        line_total: item.lineTotal,
      }))
      let { error: itemsErr } = await supabase.from('invoice_items').insert(
        rows.map((row, index) => ({ ...row, custom_description: calculated[index].custom_description ?? null })),
      )
      // Migration 0017 not run yet: save the lines without the description column.
      if (itemsErr && isMissingColumnError(itemsErr)) {
        ;({ error: itemsErr } = await supabase.from('invoice_items').insert(rows))
      }
      if (itemsErr) return { error: itemsErr.message }
    }

    // The customer's total spent follows the invoice: a changed amount, or a
    // different customer, moves the money with it.
    const oldCustomer = (stored.customer_id as string | null) ?? null
    const newCustomer = input.customer_id !== undefined ? input.customer_id : oldCustomer
    const oldTotal = Number(stored.grand_total ?? 0)
    if (oldCustomer !== newCustomer || Math.abs(grandTotal - oldTotal) > 0.005) {
      const db = saleDb(supabase)
      const addToSpent = async (customerId: string | null, amount: number) => {
        if (!customerId || amount === 0) return
        const { data: customer } = await db.from('customers').select('total_spent').eq('id', customerId).maybeSingle()
        if (!customer) return
        await db
          .from('customers')
          .update({ total_spent: Math.max(0, Math.round((Number(customer.total_spent ?? 0) + amount) * 100) / 100) })
          .eq('id', customerId)
      }
      if (oldCustomer === newCustomer) {
        await addToSpent(newCustomer, grandTotal - oldTotal)
      } else {
        await addToSpent(oldCustomer, -oldTotal)
        await addToSpent(newCustomer, grandTotal)
      }
      revalidatePath('/customers')
    }

    // Keep inventory in step with the invoice: if the products or quantities
    // changed, the old lines go back on the shelf and the new ones come off it.
    const linesAfter = calculated.map((item) => ({ product_id: item.product_id ?? null, qty: item.qty }))
    if (sameQuantities(linesBefore, linesAfter)) {
      await keepStockForInvoice(supabase, id, linesBefore)
    } else {
      await returnStock(supabase, linesBefore)
      await takeStockForInvoice(supabase, id)
      revalidatePath('/inventory')
    }

    revalidatePath('/invoices')
    revalidatePath(`/invoices/${id}`)
    return { error: null }
  } catch (err: any) {
    return { error: err.message ?? 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// DELETE (admin only)
// ---------------------------------------------------------------------------

export async function deleteInvoice(id: string): Promise<{ error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    if (!profile || profile.role !== 'admin') {
      return { error: 'Only admins can delete invoices' }
    }

    // Everything the sale changed elsewhere is read first, then undone once the
    // invoice is really gone: stock, the customer's total, the quotation, the lead.
    const { data: invoice } = await supabase
      .from('invoices')
      .select('invoice_no, quotation_id, lead_id, customer_id, grand_total')
      .eq('id', id)
      .maybeSingle()
    if (!invoice) return { error: 'Invoice not found' }
    const lines = await readInvoiceStockLines(supabase, id)

    await supabase.from('invoice_items').delete().eq('invoice_id', id)

    const { error } = await supabase.from('invoices').delete().eq('id', id)
    if (error) return { error: error.message }

    const returned = await returnStock(supabase, lines)
    const db = saleDb(supabase)

    if (invoice.customer_id) {
      const { data: customer } = await db.from('customers').select('total_spent').eq('id', invoice.customer_id).maybeSingle()
      if (customer) {
        await db
          .from('customers')
          .update({ total_spent: Math.max(0, Math.round((Number(customer.total_spent ?? 0) - Number(invoice.grand_total ?? 0)) * 100) / 100) })
          .eq('id', invoice.customer_id)
      }
    }

    // The quotation is open again: it can be converted afresh, or cancelled.
    // Being Sent, it holds the stock again; cancelling it is what frees it.
    let heldAgain = 0
    if (invoice.quotation_id) {
      await db.from('quotations').update({ stage: 'Sent' }).eq('id', invoice.quotation_id).eq('stage', 'Converted')
      heldAgain = (await syncQuotationHold(supabase, invoice.quotation_id)).held
    }

    // The lead was marked Won by this sale. With no other invoice left it is back to a sent quotation.
    if (invoice.lead_id) {
      const { count } = await db.from('invoices').select('id', { count: 'exact', head: true }).eq('lead_id', invoice.lead_id)
      if ((count ?? 0) === 0) {
        await db.from('leads').update({ stage: 'Quotation Sent' }).eq('id', invoice.lead_id).eq('stage', 'Won')
      }
      await db.from('lead_activities').insert({
        lead_id: invoice.lead_id,
        type: 'note',
        text:
          `Invoice ${invoice.invoice_no} was deleted` +
          (heldAgain > 0
            ? ' — its quotation is open again and holds the stock; cancel the quotation to free it'
            : returned > 0
              ? ` — ${returned} ${returned === 1 ? 'unit' : 'units'} returned to stock`
              : ''),
        by: user.id,
      })
      revalidatePath(`/leads/${invoice.lead_id}`)
    }

    revalidatePath('/invoices')
    revalidatePath('/quotations')
    revalidatePath('/inventory')
    revalidatePath('/customers')
    revalidatePath('/leads')
    revalidatePath('/dashboard')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

export async function updatePaymentStatus(
  id: string,
  status: PaymentStatus,
): Promise<{ error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }

    const { error } = await supabase
      .from('invoices')
      .update({ payment_status: status })
      .eq('id', id)

    if (error) return { error: error.message }

    revalidatePath('/invoices')
    revalidatePath(`/invoices/${id}`)
    revalidatePath('/dashboard')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}
