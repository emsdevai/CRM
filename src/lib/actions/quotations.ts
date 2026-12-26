'use server'

import { createClient } from '@/lib/supabase/server'
import { createServerClient } from '@supabase/ssr'
import { revalidatePath } from 'next/cache'
import type {
  Quotation,
  QuotationWithItems,
  QuotationFull,
  QuotationStage,
  Invoice,
  Lead,
  Customer,
  Product,
} from '@/lib/types/database'
import { getCurrentUserProfile, getRequestUser, isMissingColumnError } from '@/lib/server/context'
import { checkLeadEdit } from '@/lib/server/lead-guard'
import {
  computeDocumentTotals,
  documentExtraColumns,
  normalizeTaxType,
  EXTRAS_SETUP_MESSAGE,
} from '@/lib/document-totals'
import { nextCompanyInvoiceSequence } from '@/lib/server/invoice-number'
import { formatInvoiceNo, nextInvoiceSequence } from '@/lib/invoice-number'
import { todayIST } from '@/lib/utils/dates'
import { findDeletedProducts, findStockShortfalls, releaseQuotationHold, saleDb, shortfallMessage, takeStockForInvoice } from '@/lib/server/stock'
import { unitsAlreadyCounted } from '@/lib/stock'
import { isDay } from '@/lib/utils/dates'
import { getCurrentAccess, tabError } from '@/lib/server/access'
import { getDocumentDefaults, type DocumentDefaults } from '@/lib/server/company'
import { quotationDay } from '@/lib/quotation'
import { getStaffDirectory } from '@/lib/server/staff-directory'
import { withCataloguePrices } from '@/lib/server/catalogue-prices'
import {
  approvalLevel,
  decideStageChange,
  highestDiscount,
  invalidLine,
  needsApproval,
  stageAfterEdit,
  type DiscountLine,
  type StageAction,
} from '@/lib/quotation-rules'

// ---------------------------------------------------------------------------
// Photo for a custom item (a picture the customer sent, or one taken on the spot)
// ---------------------------------------------------------------------------

const MAX_ITEM_IMAGE_BYTES = 2 * 1024 * 1024

/** WebP, JPEG or PNG, judged by the file's first bytes rather than its name. */
function sniffImageType(bytes: Uint8Array): { ext: string; mime: string } | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (bytes.length > 8 && bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return { ext: 'png', mime: 'image/png' }
  return null
}

export async function uploadQuotationItemImage(
  formData: FormData,
): Promise<{ url: string | null; error: string | null }> {
  try {
    const { data: { user } } = await getRequestUser()
    if (!user) return { url: null, error: 'Unauthorized' }
    const denied = await tabError('quotations', 'scan')
    if (denied) return { url: null, error: denied }

    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) return { url: null, error: 'No photo received' }
    if (file.size > MAX_ITEM_IMAGE_BYTES) return { url: null, error: 'Photo is too large (2 MB at most)' }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const type = sniffImageType(bytes)
    if (!type) return { url: null, error: 'Only JPG, PNG or WebP photos can be used' }

    const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
    // Any signed-in member of staff may attach a photo to a quotation line; the
    // bucket's own rules were written for the inventory screens, so the upload is
    // done by the server once the checks above have passed.
    const storage = serviceKey
      ? createServerClient(url, serviceKey, {
          cookies: { getAll: () => [], setAll: () => {} },
          auth: { autoRefreshToken: false, persistSession: false },
        })
      : await createClient()

    const path = `quotations/${Date.now()}-${Math.random().toString(36).slice(2)}.${type.ext}`
    const { error } = await storage.storage
      .from('product-images')
      .upload(path, bytes, { contentType: type.mime, cacheControl: '31536000', upsert: false })
    if (error) return { url: null, error: `Photo upload failed: ${error.message}` }

    return { url: storage.storage.from('product-images').getPublicUrl(path).data.publicUrl, error: null }
  } catch (err) {
    console.error('uploadQuotationItemImage error:', err)
    return { url: null, error: 'Photo upload failed. Please try again.' }
  }
}

/** Standard terms and the company GSTIN, for the new-quotation form. */
export async function getQuotationDefaults(): Promise<DocumentDefaults> {
  const { data: { user } } = await getRequestUser()
  if (!user) return { standardTerms: '', sellerGstin: '', gstView: 'included' }
  return getDocumentDefaults()
}

// ---------------------------------------------------------------------------
// Search helpers (used by QuotationBuilder client component)
// ---------------------------------------------------------------------------

export async function searchLeads(query: string): Promise<Lead[]> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return []

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'

    let q = supabase
      .from('leads')
      .select('id, name, phone, stage, email, assigned_to, city, state')
      .neq('stage', 'Won')
      .neq('stage', 'Lost')
      .order('name', { ascending: true })
      .limit(20)

    if (role === 'salesperson') {
      q = q.eq('assigned_to', user.id)
    } else if (role === 'manager') {
      const { data: team } = await supabase
        .from('profiles')
        .select('id')
        .or(`id.eq.${user.id},manager_id.eq.${user.id}`)
      const ids = team?.map((p: { id: string }) => p.id) ?? [user.id]
      q = q.in('assigned_to', ids)
    }

    const trimmed = query.trim()
    if (trimmed) {
      // Phone-first: if query looks like a phone number, exact-match phone first
      const isPhone = /^[\d\s+\-()]{7,}$/.test(trimmed)
      if (isPhone) {
        q = q.or(`phone.ilike.%${trimmed}%,name.ilike.%${trimmed}%`)
      } else {
        q = q.or(`name.ilike.%${trimmed}%,phone.ilike.%${trimmed}%,email.ilike.%${trimmed}%`)
      }
    }

    const { data } = await q
    if (!data) return []
    // Phone exact-match rows bubble to top
    const trimmed2 = query.trim()
    if (trimmed2 && /^[\d\s+\-()]{7,}$/.test(trimmed2)) {
      const digits = trimmed2.replace(/\D/g, '')
      return (data as Lead[]).sort((a, b) => {
        const aMatch = a.phone.replace(/\D/g, '').includes(digits) ? 0 : 1
        const bMatch = b.phone.replace(/\D/g, '').includes(digits) ? 0 : 1
        return aMatch - bMatch
      })
    }
    return (data ?? []) as Lead[]
  } catch {
    return []
  }
}

export async function searchCustomers(query: string): Promise<Customer[]> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return []

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'

    let q = supabase
      .from('customers')
      .select('id, name, phone, customer_number, email, salesperson_id, address, city, state, pincode, gst_number')
      .order('name', { ascending: true })
      .limit(20)

    // Salespersons can see ALL customers so they can create quotations for
    // any existing client (not just ones previously assigned to them).
    if (role === 'manager') {
      const { data: team } = await supabase
        .from('profiles')
        .select('id')
        .or(`id.eq.${user.id},manager_id.eq.${user.id}`)
      const ids = team?.map((p: { id: string }) => p.id) ?? [user.id]
      q = q.in('salesperson_id', ids)
    }

    const trimmed = query.trim()
    if (trimmed) {
      const isPhone = /^[\d\s+\-()]{7,}$/.test(trimmed)
      if (isPhone) {
        q = q.or(`phone.ilike.%${trimmed}%,name.ilike.%${trimmed}%`)
      } else {
        q = q.or(`name.ilike.%${trimmed}%,phone.ilike.%${trimmed}%,customer_number.ilike.%${trimmed}%`)
      }
    }

    const { data } = await q
    if (!data) return []
    // Phone matches first
    const trimmed2 = query.trim()
    if (trimmed2 && /^[\d\s+\-()]{7,}$/.test(trimmed2)) {
      const digits = trimmed2.replace(/\D/g, '')
      return (data as Customer[]).sort((a, b) => {
        const aMatch = (a.phone ?? '').replace(/\D/g, '').includes(digits) ? 0 : 1
        const bMatch = (b.phone ?? '').replace(/\D/g, '').includes(digits) ? 0 : 1
        return aMatch - bMatch
      })
    }
    return (data ?? []) as Customer[]
  } catch {
    return []
  }
}

export async function searchProducts(query: string): Promise<Product[]> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return []

    let q = supabase
      .from('products')
      .select('id, sku, name, price, gst_pct, stock, image_url, category, barcode, hsn_code, description')
      .order('name', { ascending: true })
      .limit(30)

    if (query.trim()) {
      q = q.or(`name.ilike.%${query}%,sku.ilike.%${query}%,barcode.ilike.%${query}%`)
    }

    const { data } = await q
    return (data ?? []) as Product[]
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function getScopedQuotationIds(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  role: string,
) {
  if (role === 'admin') return null // no filter needed

  if (role === 'manager') {
    const { data: team } = await supabase
      .from('profiles')
      .select('id')
      .or(`id.eq.${userId},manager_id.eq.${userId}`)
    return team?.map((p) => p.id) ?? [userId]
  }

  return [userId]
}

// ---------------------------------------------------------------------------
// READ
// ---------------------------------------------------------------------------

export async function getQuotations(filters: {
  stage?: string
  leadId?: string
  page?: number
  pageSize?: number
}) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await getRequestUser()
    if (authError || !user) return { data: [], count: 0, error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'
    const page = filters.page ?? 1
    const pageSize = filters.pageSize ?? 20
    const from = (page - 1) * pageSize
    const to = from + pageSize - 1

    let query = supabase
      .from('quotations')
      .select(
        `
        *,
        creator:profiles!quotations_created_by_fkey(id, name, role),
        lead:leads(id, name, phone),
        customer:customers(id, name, customer_number),
        items:quotation_items(id)
      `,
        { count: 'exact' },
      )
      .order('created_at', { ascending: false })
      .range(from, to)

    // Role scoping
    if (role !== 'admin') {
      const scopeIds = await getScopedQuotationIds(supabase, user.id, role)
      if (scopeIds) query = query.in('created_by', scopeIds)
    }

    if (filters.stage && filters.stage !== 'all') {
      query = query.eq('stage', filters.stage)
    }
    if (filters.leadId) {
      query = query.eq('lead_id', filters.leadId)
    }

    const { data, count, error } = await query
    if (error) return { data: [], count: 0, error: error.message }

    return { data: data ?? [], count: count ?? 0, error: null }
  } catch (err) {
    return { data: [], count: 0, error: 'Unexpected error' }
  }
}

export async function getQuotationById(id: string): Promise<{
  data: QuotationFull | null
  error: string | null
}> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: null, error: 'Unauthorized' }

    const { data, error } = await supabase
      .from('quotations')
      .select(
        `
        *,
        items:quotation_items(*, product:products(id, hsn_code, description)),
        creator:profiles!quotations_created_by_fkey(id, name, role, phone),
        approver:profiles!quotations_approval_required_from_fkey(id, name, role),
        lead:leads(id, name, phone, email, stage, city, state),
        customer:customers(id, name, customer_number, phone, email, address, city, state, gst_number)
      `,
      )
      .eq('id', id)
      .single()

    if (error) return { data: null, error: error.message }
    return { data: data as QuotationFull, error: null }
  } catch {
    return { data: null, error: 'Unexpected error' }
  }
}

export async function getPendingApprovals() {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: [], error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'
    if (role === 'salesperson') return { data: [], error: null }

    let query = supabase
      .from('quotations')
      .select(
        `
        *,
        creator:profiles!quotations_created_by_fkey(id, name),
        lead:leads(id, name),
        items:quotation_items(id, name, qty, unit_price, discount_pct, line_total)
      `,
      )
      .eq('stage', 'Pending Approval')
      .order('created_at', { ascending: true })

    if (role === 'manager') {
      query = query.eq('approval_required_from', user.id)
    }

    const { data, error } = await query
    if (error) return { data: [], error: error.message }
    return { data: data ?? [], error: null }
  } catch {
    return { data: [], error: 'Unexpected error' }
  }
}

export async function getDiscountRule(role: string) {
  const supabase = await createClient()

  // Check for per-person override on the current user's profile
  const { data: { user } } = await getRequestUser()
  if (user) {
    const { profile: profile } = await getCurrentUserProfile()
    if (profile?.max_discount_pct != null) {
      const max = profile.max_discount_pct as number
      return { min_pct: 0, max_pct: max, requires_approval_above: max }
    }
  }

  // A role made by the admin carries its own limits.
  const current = await getCurrentAccess()
  if (current?.profile.custom_role_id && current.access.role !== 'admin') {
    const max = Number(current.appRole?.max_discount_pct ?? 0)
    return { min_pct: 0, max_pct: max, requires_approval_above: Number(current.appRole?.approval_above_pct ?? max) }
  }

  const { data } = await supabase
    .from('discount_rules')
    .select('*')
    .eq('role', role)
    .single()
  const fallback = role === 'admin' ? 100 : role === 'manager' ? 15 : 10
  return data ?? { min_pct: 0, max_pct: fallback, requires_approval_above: fallback }
}

/**
 * The catalogue price of a custom item that is really a catalogue product, else
 * null. Only for the warning on the form: the save checks again.
 */
export async function getCustomItemCataloguePrice(name: string): Promise<number | null> {
  try {
    const { supabase, user } = await getCurrentUserProfile()
    if (!user) return null
    const [line] = await withCataloguePrices(supabase, [{ name }])
    return line.catalogue_price
  } catch {
    return null
  }
}

/** Who a request for approval is addressed to. Admins see every request, whoever it names. */
async function findApprover(
  supabase: Awaited<ReturnType<typeof createClient>>,
  role: string,
  managerId: string | null | undefined,
  maxDiscount: number,
): Promise<string | null> {
  if (managerId && approvalLevel(role, managerId, maxDiscount) === 'manager') return managerId
  const staff = await getStaffDirectory(supabase)
  return staff.find((person) => person.role === 'admin')?.id ?? null
}

/** Everything decideStageChange needs to know about a quotation and the person changing it. */
async function readStageChange(id: string) {
  const { supabase, user, profile } = await getCurrentUserProfile()
  if (!user || !profile) return { error: 'Unauthorized' }

  const { data: quotation } = await supabase
    .from('quotations')
    .select('created_by, stage, lead_id, grand_total, items:quotation_items(product_id, name, sku, qty, unit_price, discount_pct)')
    .eq('id', id)
    .maybeSingle()
  if (!quotation) return { error: 'Quotation not found' }

  return {
    supabase,
    profile,
    quotation,
    maxDiscount: highestDiscount(await withCataloguePrices(supabase, (quotation.items ?? []) as DiscountLine[])),
    actor: { id: user.id, role: profile.role as string, rule: await getDiscountRule(profile.role) },
  }
}

const BAD_DATE = 'Choose a valid quotation date'
const DATE_SETUP_MESSAGE = 'The quotation date cannot be changed yet: database file 0024 has to be run in Supabase first.'
const STAGE_CHANGED = 'This quotation changed while you were looking at it. Refresh and try again.'

// ---------------------------------------------------------------------------
// CREATE
// ---------------------------------------------------------------------------

export interface QuotationItemInput {
  product_id?: string | null
  is_custom?: boolean
  custom_description?: string
  name: string
  sku?: string
  image_url?: string
  qty: number
  unit_price: number
  discount_pct: number
  gst_pct: number
}

export async function createQuotation(input: {
  lead_id?: string | null
  customer_id?: string | null
  items: QuotationItemInput[]
  notes?: string
  /** The date printed on the quotation (YYYY-MM-DD); empty = today. */
  quotation_date?: string | null
  freight_charges?: number
  /** Packing / loading / installation and similar, before GST. */
  extra_charges?: number
  /** GST rate on the extra charges; 0 = no GST on them. */
  extra_charges_gst_pct?: number
  /** intra = CGST + SGST, inter = IGST, null = decide from the customer's state. */
  tax_type?: 'intra' | 'inter' | null
  /** Terms for this quotation, one per line; empty = the company's standard terms. */
  terms?: string | null
  /** true = always save as Draft regardless of discount */
  asDraft?: boolean
}): Promise<{ data: Quotation | null; error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: null, error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const role = profile?.role ?? 'salesperson'

    // A quotation for a lead can only be made by someone who may change that lead.
    if (input.lead_id) {
      const allowed = await checkLeadEdit(input.lead_id)
      if (!allowed.ok) return { data: null, error: allowed.error }
    }

    if (input.quotation_date && !isDay(input.quotation_date)) return { data: null, error: BAD_DATE }
    const quotationDate = input.quotation_date || todayIST()

    const badLine = invalidLine(input.items)
    if (badLine) return { data: null, error: badLine }

    const deleted = await findDeletedProducts(supabase, input.items)
    if (deleted) return { data: null, error: deleted }

    const shortfalls = await findStockShortfalls(supabase, input.items)
    if (shortfalls.length > 0) return { data: null, error: shortfallMessage(shortfalls) }

    // Calculate line items
    const calculatedItems = input.items.map((item) => {
      const line_base = item.unit_price * item.qty
      const line_discount = line_base * (item.discount_pct / 100)
      const taxable = line_base - line_discount
      const gst_amt = taxable * (item.gst_pct / 100)
      const line_total = taxable + gst_amt
      return { ...item, line_base, line_discount, taxable, gst_amt, line_total }
    })

    const docTotals = computeDocumentTotals({
      items: input.items,
      extraCharges: input.extra_charges,
      extraChargesGstPct: input.extra_charges_gst_pct,
      freight: input.freight_charges,
    })
    const subtotal = docTotals.gross
    const discount_total = docTotals.discount
    const gst_total = docTotals.gst // items + GST on the extra charges
    const freight_charges = docTotals.freight
    const grand_total = docTotals.grandTotal
    const extras = documentExtraColumns(input, docTotals)

    // Determine if approval is needed
    const maxDiscount = highestDiscount(await withCataloguePrices(supabase, input.items))
    const rule = await getDiscountRule(role)
    let stage: QuotationStage = input.asDraft ? 'Draft' : 'Sent'
    let approval_required_from: string | null = null

    if (!input.asDraft && needsApproval({ role, rule }, maxDiscount)) {
      stage = 'Pending Approval'
      approval_required_from = await findApprover(supabase, role, profile?.manager_id, maxDiscount)
    }

    // Insert quotation
    const header = {
      lead_id: input.lead_id ?? null,
      customer_id: input.customer_id ?? null,
      stage,
      subtotal,
      discount_total,
      gst_total,
      freight_charges,
      grand_total,
      notes: input.notes ?? null,
      created_by: user.id,
      approval_required_from,
    }
    let { data: quotation, error: qError } = await supabase
      .from('quotations')
      .insert({ ...header, ...extras.columns, quotation_date: quotationDate })
      .select()
      .single()

    // Migration 0024 not run yet: today is what an empty date means anyway.
    if (qError && isMissingColumnError(qError)) {
      if (quotationDate !== todayIST()) return { data: null, error: DATE_SETUP_MESSAGE }
      ;({ data: quotation, error: qError } = await supabase
        .from('quotations')
        .insert({ ...header, ...extras.columns })
        .select()
        .single())
    }
    // Migration 0017 not run yet: carry on without its columns if none was used.
    if (qError && isMissingColumnError(qError)) {
      if (extras.used) return { data: null, error: EXTRAS_SETUP_MESSAGE }
      ;({ data: quotation, error: qError } = await supabase.from('quotations').insert(header).select().single())
    }

    if (qError || !quotation) return { data: null, error: qError?.message ?? 'Could not save the quotation' }

    // Insert line items
    const itemRows = calculatedItems.map((item, idx) => ({
      quotation_id: quotation.id,
      product_id: item.product_id ?? null,
      is_custom: item.is_custom ?? false,
      custom_description: item.custom_description ?? null,
      name: item.name,
      sku: item.sku ?? '',
      image_url: item.image_url ?? null,
      qty: item.qty,
      unit_price: item.unit_price,
      discount_pct: item.discount_pct,
      gst_pct: item.gst_pct,
      line_base: item.line_base,
      line_discount: item.line_discount,
      taxable: item.taxable,
      gst_amt: item.gst_amt,
      line_total: item.line_total,
      sort_order: idx,
    }))

    const { error: itemsError } = await supabase
      .from('quotation_items')
      .insert(itemRows)

    if (itemsError) {
      // Do not leave an empty quotation behind. Only an admin may delete one, so the server does it.
      const { error: undoError } = await saleDb(supabase).from('quotations').delete().eq('id', quotation.id)
      if (undoError) console.error('createQuotation: empty quotation left behind', quotation.id, undoError.message)
      return { data: null, error: itemsError.message }
    }

    // Log lead activity
    if (input.lead_id) {
      await supabase.from('lead_activities').insert({
        lead_id: input.lead_id,
        type: 'quote',
        text: `Quotation created — ₹${Math.round(grand_total).toLocaleString('en-IN')} (${stage})`,
        by: user.id,
      })

      if (stage === 'Sent' || stage === 'Pending Approval') {
        await supabase
          .from('leads')
          .update({ stage: 'Quotation Sent' })
          .eq('id', input.lead_id)
      }
    }

    revalidatePath('/quotations')
    revalidatePath('/leads')
    return { data: quotation, error: null }
  } catch (err) {
    return { data: null, error: 'Unexpected error creating quotation' }
  }
}

// ---------------------------------------------------------------------------
// APPROVE / REJECT
// ---------------------------------------------------------------------------

export async function approveQuotation(
  id: string,
): Promise<{ error: string | null }> {
  try {
    const change = await readStageChange(id)
    if (change.error !== undefined) return { error: change.error }
    const { supabase, quotation, actor, maxDiscount } = change

    const decision = decideStageChange({
      action: 'approve', stage: quotation.stage, createdBy: quotation.created_by, maxDiscount, actor,
    })
    if (decision.error !== undefined) return { error: decision.error }

    const { data: updated, error } = await supabase
      .from('quotations')
      .update({
        stage: decision.to,
        approved_by: actor.id,
        approval_required_from: null,
      })
      .eq('id', id)
      .eq('stage', quotation.stage)
      .select('id')

    if (error) return { error: error.message }
    if (!updated || updated.length === 0) return { error: STAGE_CHANGED }

    if (quotation.lead_id) {
      await supabase.from('lead_activities').insert({
        lead_id: quotation.lead_id,
        type: 'approval',
        text: `Quotation approved — ₹${Math.round(quotation.grand_total ?? 0).toLocaleString('en-IN')}`,
        by: actor.id,
      })
    }

    revalidatePath('/quotations')
    revalidatePath('/dashboard')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

export async function rejectQuotation(
  id: string,
  reason: string,
): Promise<{ error: string | null }> {
  try {
    const change = await readStageChange(id)
    if (change.error !== undefined) return { error: change.error }
    const { supabase, quotation, actor, maxDiscount } = change

    const decision = decideStageChange({
      action: 'reject', stage: quotation.stage, createdBy: quotation.created_by, maxDiscount, actor,
    })
    if (decision.error !== undefined) return { error: decision.error }

    const { data: updated, error } = await supabase
      .from('quotations')
      .update({
        stage: decision.to,
        rejected_by: actor.id,
        reject_reason: reason,
      })
      .eq('id', id)
      .eq('stage', quotation.stage)
      .select('id')

    if (error) return { error: error.message }
    if (!updated || updated.length === 0) return { error: STAGE_CHANGED }

    if (quotation.lead_id) {
      await supabase.from('lead_activities').insert({
        lead_id: quotation.lead_id,
        type: 'approval',
        text: `Quotation rejected — ${reason || 'No reason given'}`,
        by: actor.id,
      })
    }

    revalidatePath('/quotations')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// CANCEL — the customer is not going ahead.
// ---------------------------------------------------------------------------

/**
 * Closes a quotation that has not become an invoice: the person who made it, a
 * manager or an admin. It is kept, as Rejected, with the reason.
 */
export async function cancelQuotation(
  id: string,
  reason?: string,
): Promise<{ error: string | null; released?: number }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }
    const { profile } = await getCurrentUserProfile()
    if (!profile) return { error: 'Unauthorized' }

    const { data: quotation } = await supabase
      .from('quotations')
      .select('created_by, stage, lead_id')
      .eq('id', id)
      .maybeSingle()
    if (!quotation) return { error: 'Quotation not found' }

    const mayCancel = profile.role !== 'salesperson' || quotation.created_by === user.id
    if (!mayCancel) return { error: 'Only the person who made this quotation, a manager or an admin can cancel it' }
    if (quotation.stage === 'Converted') {
      return { error: 'This quotation is already an invoice. Delete the invoice first; its stock goes back to this quotation.' }
    }
    if (quotation.stage === 'Rejected') return { error: 'This quotation is already closed.' }

    const why = (reason ?? '').trim().slice(0, 300)
    const { data: closed, error } = await supabase
      .from('quotations')
      .update({ stage: 'Rejected', rejected_by: user.id, reject_reason: why ? `Cancelled: ${why}` : 'Cancelled' })
      .eq('id', id)
      .eq('stage', quotation.stage)
      .select('id')
    if (error) return { error: error.message }
    if (!closed || closed.length === 0) return { error: 'This quotation changed while you were looking at it. Refresh and try again.' }

    const released = await releaseQuotationHold(supabase, id)

    if (quotation.lead_id) {
      await supabase.from('lead_activities').insert({
        lead_id: quotation.lead_id,
        type: 'note',
        text: `Quotation cancelled${why ? ` — ${why}` : ''}${released > 0 ? ` (${released} ${released === 1 ? 'unit' : 'units'} back in stock)` : ''}`,
        by: user.id,
      })
      revalidatePath(`/leads/${quotation.lead_id}`)
    }

    revalidatePath('/quotations')
    revalidatePath(`/quotations/${id}`)
    revalidatePath('/inventory')
    revalidatePath('/dashboard')
    return { error: null, released }
  } catch {
    return { error: 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// CONVERT TO INVOICE
// ---------------------------------------------------------------------------

export async function convertToInvoice(
  quotationId: string,
): Promise<{ data: Invoice | null; error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { data: null, error: 'Unauthorized' }

    // Fetch full quotation
    const { data: quotation, error: qError } = await supabase
      .from('quotations')
      .select('*, items:quotation_items(*), lead:leads(*)')
      .eq('id', quotationId)
      .single()

    if (qError || !quotation) return { data: null, error: qError?.message ?? 'Quotation not found' }
    if (quotation.stage !== 'Sent') return { data: null, error: 'Quotation must be in Sent stage to convert' }

    // Units an older quotation still holds count as available for its own invoice.
    const ownHold = (quotation.items ?? []).map((item: { product_id?: string | null; qty: number; stock_taken?: number | null }) => ({
      product_id: item.product_id ?? null,
      units: item.stock_taken ?? 0,
    }))
    const shortfalls = await findStockShortfalls(supabase, quotation.items ?? [], ownHold)
    if (shortfalls.length > 0) return { data: null, error: shortfallMessage(shortfalls) }

    // Claim the quotation before anything else: only one conversion can turn it
    // from Sent to Converted, so a double click (or two people) cannot make two
    // invoices and take the stock twice. Released again if the invoice fails.
    const sale = saleDb(supabase)
    const { data: claimed, error: claimError } = await sale
      .from('quotations')
      .update({ stage: 'Converted' })
      .eq('id', quotationId)
      .eq('stage', 'Sent')
      .select('id')
    if (claimError) return { data: null, error: claimError.message }
    if (!claimed || claimed.length === 0) {
      return { data: null, error: 'This quotation has already been converted to an invoice.' }
    }
    const release = async () => {
      await sale.from('quotations').update({ stage: 'Sent' }).eq('id', quotationId).eq('stage', 'Converted')
    }

    // Next invoice number: one more than the highest in the whole company. It is
    // not derived from what this user can see — a salesperson only sees their own
    // invoices, which used to produce numbers that were already taken.
    const year = todayIST().slice(0, 4)
    let sequence = await nextCompanyInvoiceSequence()
    if (sequence === null) {
      const { data: visible } = await supabase
        .from('invoices')
        .select('invoice_no')
        .order('created_at', { ascending: false })
        .limit(500)
      sequence = nextInvoiceSequence(((visible ?? []) as { invoice_no: string | null }[]).map((row) => row.invoice_no))
    }
    let invoiceNo = formatInvoiceNo(year, sequence)

    // Ensure customer exists
    let customerId = quotation.customer_id
    if (!customerId && quotation.lead_id && quotation.lead) {
      const lead = quotation.lead as any
      // Check if customer already exists for this lead
      const { data: existingCustomer } = await supabase
        .from('customers')
        .select('id')
        .eq('lead_id', quotation.lead_id)
        .maybeSingle()

      if (existingCustomer) {
        customerId = existingCustomer.id
      } else {
        // Create new customer from lead
        const custNum = `JB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 9000) + 1000}`
        const { data: newCustomer, error: custError } = await supabase
          .from('customers')
          .insert({
            lead_id: quotation.lead_id,
            customer_number: custNum,
            name: lead.name,
            email: lead.email ?? null,
            phone: lead.phone,
            address: lead.address ?? null,
            city: lead.city ?? null,
            state: lead.state ?? null,
            demographic: lead.demographic ?? {},
            total_spent: 0,
            salesperson_id: quotation.created_by,
          })
          .select()
          .single()

        if (custError) {
          await release()
          return { data: null, error: custError.message }
        }
        customerId = newCustomer.id
      }
    }

    // Create invoice. If two people convert at the same moment and pick the same
    // number, the database rejects the second one (unique invoice_no); take the
    // next number and try again instead of showing that error.
    const q = quotation as Record<string, any>
    const invoiceHeader: Record<string, unknown> = {
      quotation_id: quotationId,
      customer_id: customerId,
      lead_id: quotation.lead_id ?? null,
      subtotal: quotation.subtotal,
      discount_total: quotation.discount_total,
      gst_total: quotation.gst_total,
      grand_total: quotation.grand_total,
      freight_charges: Number(q.freight_charges ?? 0),
      payment_status: 'Pending',
      salesperson_id: quotation.created_by,
    }
    // The address blocks typed on the quotation go on to the invoice as they are.
    if (q.billed_to && typeof q.billed_to === 'object' && q.billed_to.name) invoiceHeader.billed_to = q.billed_to
    if (q.shipped_to && typeof q.shipped_to === 'object' && q.shipped_to.name) invoiceHeader.shipped_to = q.shipped_to
    // Migration 0017 columns: only present on the quotation once it has been run.
    const invoiceExtras: Record<string, unknown> = {
      extra_charges: Number(q.extra_charges ?? 0),
      extra_charges_gst_pct: Number(q.extra_charges_gst_pct ?? 0),
      tax_type: normalizeTaxType(q.tax_type),
      terms: typeof q.terms === 'string' && q.terms.trim() ? q.terms : null,
    }

    let invoice: any = null
    let invError: { code?: string; message: string } | null = null
    let withExtras = true
    let numberOffset = 0
    for (let attempt = 0; attempt < 30; attempt++) {
      invoiceNo = formatInvoiceNo(year, sequence + numberOffset)
      const result = await supabase
        .from('invoices')
        .insert({ ...invoiceHeader, invoice_no: invoiceNo, ...(withExtras ? invoiceExtras : {}) })
        .select()
        .single()
      invoice = result.data
      invError = result.error
      if (invError && withExtras && isMissingColumnError(invError)) {
        withExtras = false // migration 0017 not run: the quotation had none of these either
        continue
      }
      const duplicateNumber = invError?.code === '23505' && /invoice_no/i.test(invError.message)
      if (!duplicateNumber) break
      numberOffset++
    }

    if (invError || !invoice) {
      await release()
      return { data: null, error: invError?.message ?? 'Could not create the invoice. Please try again.' }
    }

    // Copy items to invoice_items
    const items = (quotation.items as any[]) ?? []
    if (items.length > 0) {
      const invoiceItems = items.map((item: any) => ({
        invoice_id: invoice.id,
        product_id: item.product_id ?? null,
        name: item.name,
        sku: item.sku ?? '',
        image_url: item.image_url ?? null,
        qty: item.qty,
        unit_price: item.unit_price,
        discount_pct: item.discount_pct,
        gst_pct: item.gst_pct,
        line_total: item.line_total,
      }))
      // The description typed on the quotation line travels with it (0017 column).
      const describedItems = invoiceItems.map((row, index) => ({
        ...row,
        custom_description: items[index].custom_description ?? null,
      }))
      const { error: itemsError } = await supabase.from('invoice_items').insert(describedItems)
      if (itemsError) {
        const { error: retryError } = await supabase.from('invoice_items').insert(invoiceItems)
        if (retryError) console.error('convertToInvoice: could not copy items', retryError.message)
      }

      // This is where stock goes down: each invoice line notes what it took.
      // Units an older quotation still held go back first.
      await releaseQuotationHold(supabase, quotationId)
      await takeStockForInvoice(supabase, invoice.id)
    }

    // Update lead stage to Won
    if (quotation.lead_id) {
      await supabase
        .from('leads')
        .update({ stage: 'Won', customer_id: customerId })
        .eq('id', quotation.lead_id)

      await supabase.from('lead_activities').insert({
        lead_id: quotation.lead_id,
        type: 'order',
        text: `Converted to Invoice ${invoiceNo} — ₹${Math.round(quotation.grand_total).toLocaleString('en-IN')}`,
        by: user.id,
      })
    }

    // Update customer total spent
    if (customerId) {
      const { data: cust } = await supabase
        .from('customers')
        .select('total_spent')
        .eq('id', customerId)
        .single()
      await supabase
        .from('customers')
        .update({ total_spent: (cust?.total_spent ?? 0) + quotation.grand_total })
        .eq('id', customerId)
    }

    revalidatePath('/quotations')
    revalidatePath('/invoices')
    revalidatePath('/inventory')
    revalidatePath('/leads')
    revalidatePath('/dashboard')
    return { data: invoice, error: null }
  } catch (err) {
    console.error('convertToInvoice error:', err)
    return { data: null, error: 'Unexpected error converting quotation' }
  }
}

// ---------------------------------------------------------------------------
// DELETE (admin only)
// ---------------------------------------------------------------------------

export async function deleteQuotation(id: string): Promise<{ error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    if (!profile || profile.role !== 'admin') {
      return { error: 'Only admins can delete quotations' }
    }

    const { data: quotation } = await supabase
      .from('quotations')
      .select('lead_id')
      .eq('id', id)
      .single()

    // A quotation that became an invoice is a sale: its stock is out and the
    // customer has been billed. Deleting only the quotation used to leave all of
    // that behind with nothing pointing at it. The invoice has to go first.
    const { data: invoices } = await supabase.from('invoices').select('invoice_no').eq('quotation_id', id).limit(1)
    if (invoices && invoices.length > 0) {
      return {
        error: `This quotation became invoice ${invoices[0].invoice_no}. Delete that invoice first (its stock goes back to inventory), then delete the quotation.`,
      }
    }

    // Whatever it was holding goes back on the shelf before its lines disappear.
    await releaseQuotationHold(supabase, id)
    revalidatePath('/inventory')

    // Items cascade on delete; belt-and-suspenders delete anyway
    await supabase.from('quotation_items').delete().eq('quotation_id', id)

    const { error } = await supabase.from('quotations').delete().eq('id', id)
    if (error) return { error: error.message }

    revalidatePath('/quotations')
    if (quotation?.lead_id) revalidatePath(`/leads/${quotation.lead_id}`)
    revalidatePath('/dashboard')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

/**
 * Sends a Draft or submits it for approval. Approving, rejecting, cancelling and
 * converting have their own actions.
 */
export async function updateQuotationStage(
  id: string,
  stage: QuotationStage,
): Promise<{ error: string | null }> {
  try {
    const actions: Partial<Record<QuotationStage, StageAction>> = { 'Pending Approval': 'submit', Sent: 'send' }
    const action = actions[stage]
    if (!action) return { error: `A quotation cannot be moved to ${stage} this way` }

    const change = await readStageChange(id)
    if (change.error !== undefined) return { error: change.error }
    const { supabase, profile, quotation, actor, maxDiscount } = change

    const decision = decideStageChange({
      action, stage: quotation.stage, createdBy: quotation.created_by, maxDiscount, actor,
    })
    if (decision.error !== undefined) return { error: decision.error }

    const { data: updated, error } = await supabase
      .from('quotations')
      .update({
        stage: decision.to,
        approval_required_from:
          action === 'submit' ? await findApprover(supabase, actor.role, profile.manager_id, maxDiscount) : null,
      })
      .eq('id', id)
      .eq('stage', quotation.stage)
      .select('id')

    if (error) return { error: error.message }
    if (!updated || updated.length === 0) return { error: STAGE_CHANGED }
    revalidatePath('/quotations')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// UPDATE META (title, notes, stage) — admin or draft owner
// ---------------------------------------------------------------------------
export async function updateQuotationMeta(
  id: string,
  input: {
    title?: string | null
    notes?: string | null
    stage?: QuotationStage
  },
): Promise<{ error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const { data: quotation } = await supabase
      .from('quotations')
      .select('created_by, stage')
      .eq('id', id)
      .single()

    if (!quotation) return { error: 'Quotation not found' }

    const isAdmin = profile?.role === 'admin'
    const isOwnerAndDraft = quotation.created_by === user.id && quotation.stage === 'Draft'

    if (!isAdmin && !isOwnerAndDraft) {
      return { error: 'Only admins or the owner of a Draft quotation can edit it' }
    }

    const updatePayload: Record<string, unknown> = {}
    if (input.title !== undefined) updatePayload.title = input.title || null
    if (input.notes !== undefined) updatePayload.notes = input.notes || null
    if (input.stage !== undefined && isAdmin) updatePayload.stage = input.stage

    const { error } = await supabase
      .from('quotations')
      .update(updatePayload)
      .eq('id', id)

    if (error) return { error: error.message }
    revalidatePath('/quotations')
    revalidatePath(`/quotations/${id}`)
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// CHANGE OWNER — admin or manager hands a quotation to another member of staff
// ---------------------------------------------------------------------------
export async function updateQuotationOwner(
  id: string,
  ownerId: string,
): Promise<{ error: string | null }> {
  try {
    const { supabase, user, profile } = await getCurrentUserProfile()
    if (!user || !profile) return { error: 'Unauthorized' }
    if (profile.role !== 'admin' && profile.role !== 'manager') {
      return { error: 'Only an admin or manager can change the owner of a quotation' }
    }

    const { data: owner } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', ownerId)
      .maybeSingle()
    if (!owner) return { error: 'That person was not found' }

    const { data: updated, error } = await supabase
      .from('quotations')
      .update({ created_by: ownerId })
      .eq('id', id)
      .select('id')

    if (error) return { error: error.message }
    if (!updated || updated.length === 0) {
      return { error: 'This quotation could not be changed with your access' }
    }
    // An invoice made from this quotation belongs to the same salesperson, so
    // it follows the owner. Otherwise the new owner cannot see it.
    const { error: invoiceErr } = await supabase
      .from('invoices')
      .update({ salesperson_id: ownerId })
      .eq('quotation_id', id)
    if (invoiceErr) return { error: `Owner changed, but the invoice was not: ${invoiceErr.message}` }
    revalidatePath('/quotations')
    revalidatePath(`/quotations/${id}`)
    revalidatePath('/invoices')
    return { error: null }
  } catch {
    return { error: 'Unexpected error' }
  }
}

// ---------------------------------------------------------------------------
// UPDATE FULL (all fields + items) — admin or owner of Draft
// ---------------------------------------------------------------------------
export async function updateQuotationFull(
  id: string,
  input: {
    lead_id?: string | null
    customer_id?: string | null
    title?: string | null
    notes?: string | null
    quotation_date?: string
    stage?: QuotationStage
    freight_charges?: number
    extra_charges?: number
    extra_charges_gst_pct?: number
    tax_type?: 'intra' | 'inter' | null
    terms?: string | null
    billed_to?: Record<string, string> | null
    shipped_to?: Record<string, string> | null
    items: QuotationItemInput[]
  },
): Promise<{ error: string | null; needsApproval?: boolean }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await getRequestUser()
    if (!user) return { error: 'Unauthorized' }

    const { profile: profile } = await getCurrentUserProfile()

    const { data: quotation } = await supabase
      .from('quotations')
      .select('*')
      .eq('id', id)
      .single()

    if (!quotation) return { error: 'Quotation not found' }

    const isAdmin = profile?.role === 'admin'
    const isManagerOrAdmin = profile?.role === 'admin' || profile?.role === 'manager'
    const finalStages = ['Converted', 'Rejected']
    const isOwnerEditableStage = quotation.created_by === user.id && !finalStages.includes(quotation.stage as string)
    if (!isManagerOrAdmin && !isOwnerEditableStage) {
      return { error: 'You can only edit quotations you created that have not been converted or rejected' }
    }

    if (input.items.length === 0) return { error: 'Add at least one item' }
    if (input.quotation_date !== undefined && !isDay(input.quotation_date)) return { error: BAD_DATE }
    const badLine = invalidLine(input.items)
    if (badLine) return { error: badLine }

    const deleted = await findDeletedProducts(supabase, input.items)
    if (deleted) return { error: deleted }

    // Moving the quotation onto another lead needs the right to change that lead.
    if (input.lead_id && input.lead_id !== (quotation as { lead_id?: string | null }).lead_id) {
      const allowed = await checkLeadEdit(input.lead_id)
      if (!allowed.ok) return { error: allowed.error }
    }

    const { data: oldItems, error: oldItemsErr } = await supabase
      .from('quotation_items')
      .select('*')
      .eq('quotation_id', id)
    if (oldItemsErr) return { error: oldItemsErr.message }

    // A Sent quotation given more discount than this person may give goes back for approval.
    const role = profile?.role ?? 'salesperson'
    const pricedItems = await withCataloguePrices(supabase, input.items)
    const after = stageAfterEdit({
      stage: quotation.stage,
      actor: { role, rule: await getDiscountRule(role) },
      before: (oldItems ?? []) as DiscountLine[],
      after: pricedItems,
    })
    if (after.error !== undefined) return { error: after.error }
    const backForApproval = after.to !== quotation.stage

    // Someone else may have bought the piece since: the quotation can still be
    // corrected, only extra units need stock. The invoice checks the rest.
    const shortfalls = await findStockShortfalls(supabase, input.items, unitsAlreadyCounted(oldItems ?? []))
    if (shortfalls.length > 0) return { error: shortfallMessage(shortfalls) }

    // Recalculate line items
    const calculatedItems = input.items.map((item) => {
      const line_base = item.unit_price * item.qty
      const line_discount = line_base * (item.discount_pct / 100)
      const taxable = line_base - line_discount
      const gst_amt = taxable * (item.gst_pct / 100)
      const line_total = taxable + gst_amt
      return { ...item, line_base, line_discount, taxable, gst_amt, line_total }
    })

    const docTotals = computeDocumentTotals({
      items: input.items,
      extraCharges: input.extra_charges,
      extraChargesGstPct: input.extra_charges_gst_pct,
      freight: input.freight_charges,
    })
    const subtotal        = docTotals.gross
    const discount_total  = docTotals.discount
    const gst_total       = docTotals.gst // items + GST on the extra charges
    const freight_charges = docTotals.freight
    const grand_total     = docTotals.grandTotal
    const extras = documentExtraColumns(input, docTotals)

    const headerUpdate: Record<string, unknown> = {
      subtotal, discount_total, gst_total, freight_charges, grand_total,
    }
    if (input.title       !== undefined) headerUpdate.title        = input.title || null
    if (input.notes       !== undefined) headerUpdate.notes        = input.notes || null
    if (input.quotation_date !== undefined && input.quotation_date !== quotationDay(quotation)) {
      if (!('quotation_date' in quotation)) return { error: DATE_SETUP_MESSAGE }
      headerUpdate.quotation_date = input.quotation_date
    }
    if (input.lead_id     !== undefined) headerUpdate.lead_id      = input.lead_id
    if (input.customer_id !== undefined) headerUpdate.customer_id  = input.customer_id
    if (input.stage       !== undefined && isAdmin) headerUpdate.stage = input.stage
    if (backForApproval) headerUpdate.stage = after.to
    // Whoever has to approve it depends on the discount it now has.
    if (backForApproval || (quotation.stage === 'Pending Approval' && !isManagerOrAdmin)) {
      headerUpdate.approval_required_from = await findApprover(supabase, role, profile?.manager_id, highestDiscount(pricedItems))
      if (backForApproval) headerUpdate.approved_by = null
    }
    if (input.billed_to   !== undefined) headerUpdate.billed_to    = input.billed_to
    if (input.shipped_to  !== undefined) headerUpdate.shipped_to   = input.shipped_to

    // Only while the stage is still the one checked above.
    let { data: saved, error: headerErr } = await supabase
      .from('quotations')
      .update({ ...headerUpdate, ...extras.columns })
      .eq('id', id)
      .eq('stage', quotation.stage)
      .select('id')
    // Migration 0017 not run yet: carry on without its columns if none was used.
    if (headerErr && isMissingColumnError(headerErr)) {
      if (extras.used) return { error: EXTRAS_SETUP_MESSAGE }
      ;({ data: saved, error: headerErr } = await supabase
        .from('quotations')
        .update(headerUpdate)
        .eq('id', id)
        .eq('stage', quotation.stage)
        .select('id'))
    }
    if (headerErr) return { error: headerErr.message }
    if (!saved || saved.length === 0) return { error: STAGE_CHANGED }

    // The lines are about to be rewritten: units an older quotation holds go back first.
    await releaseQuotationHold(supabase, id)

    // Replace all items
    await supabase.from('quotation_items').delete().eq('quotation_id', id)

    const { error: itemsErr } = await supabase.from('quotation_items').insert(
      calculatedItems.map((item, idx) => ({
        quotation_id: id,
        product_id: item.product_id ?? null,
        is_custom: item.is_custom ?? false,
        custom_description: item.custom_description ?? null,
        name: item.name,
        sku: item.sku ?? '',
        image_url: item.image_url ?? null,
        qty: item.qty,
        unit_price: item.unit_price,
        discount_pct: item.discount_pct,
        gst_pct: item.gst_pct,
        line_base: item.line_base,
        line_discount: item.line_discount,
        taxable: item.taxable,
        gst_amt: item.gst_amt,
        line_total: item.line_total,
        sort_order: idx + 1,
      })),
    )
    if (itemsErr) return { error: itemsErr.message }

    revalidatePath('/inventory')
    revalidatePath('/quotations')
    revalidatePath(`/quotations/${id}`)
    return { error: null, needsApproval: backForApproval }
  } catch (err: unknown) {
    return { error: (err as Error).message ?? 'Unexpected error' }
  }
}
