import 'server-only'

import { createServerClient } from '@supabase/ssr'
import type { createClient } from '@/lib/supabase/server'
import { isMissingColumnError } from '@/lib/server/context'
import {
  carryTaken,
  deletedProductError,
  findShortfalls,
  holdsStock,
  unitsTaken,
  unitsToReturn,
  type ShortfallLine,
  type ShortfallProduct,
  type StockLine,
  type StockShortfall,
} from '@/lib/stock'

export { shortfallMessage, type StockShortfall } from '@/lib/stock'

type Db = Awaited<ReturnType<typeof createClient>>

/**
 * Stock is moved with the service key: the database only lets managers and
 * admins change a product, but a salesperson's sale has to move stock too. The
 * callers decide who may sell, delete or edit; this only keeps the count.
 * Falls back to the signed-in user's own client when no service key is set.
 */
function stockDb(fallback: Db): Db {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!url || !serviceKey) return fallback
  return createServerClient(url, serviceKey, {
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { autoRefreshToken: false, persistSession: false },
  }) as unknown as Db
}

interface ProductCount {
  stock: number | null
  sold_count: number | null
  type: string | null
}

/**
 * Reads a product, works out its new counts and writes them, but only if the
 * stock is still what was read: two sales of the same product at the same
 * moment cannot both count the same unit. Returns the units moved.
 */
async function changeCounts(
  db: Db,
  productId: string,
  work: (product: ProductCount) => { stock: number; sold_count: number; moved: number },
): Promise<number> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await db.from('products').select('stock, sold_count, type').eq('id', productId).maybeSingle()
    if (error) {
      console.error('[stock] could not read product', productId, error.message)
      return 0
    }
    if (!data) return 0 // the product was deleted: nothing to count
    const product = data as ProductCount
    const next = work(product)
    if (next.stock === (product.stock ?? 0) && next.sold_count === (product.sold_count ?? 0)) return next.moved

    let write = db.from('products').update({ stock: next.stock, sold_count: next.sold_count }).eq('id', productId)
    write = product.stock === null ? write.is('stock', null) : write.eq('stock', product.stock)
    const { data: written, error: writeError } = await write.select('id')
    if (writeError) {
      console.error('[stock] could not update product', productId, writeError.message)
      return 0
    }
    if (written && written.length > 0) return next.moved
    // Someone else changed the stock in between: read again.
  }
  console.error('[stock] gave up updating product after repeated changes', productId)
  return 0
}

/**
 * Takes each line's quantity off the shelf. Returns, per line, the units that
 * actually left it. `sold: false` is a hold for a quotation: the units leave the
 * shelf but are not yet counted as sold.
 */
export async function takeStock(supabase: Db, lines: StockLine[], { sold = true } = {}): Promise<number[]> {
  const db = stockDb(supabase)
  const taken: number[] = []
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(Number(line.qty) || 0))
    if (!line.product_id || qty === 0) {
      taken.push(0)
      continue
    }
    taken.push(
      await changeCounts(db, line.product_id, (product) => {
        const moved = unitsTaken(product.stock, qty)
        return { stock: (product.stock ?? 0) - moved, sold_count: (product.sold_count ?? 0) + (sold ? qty : 0), moved }
      }),
    )
  }
  return taken
}

/** Puts lines back on the shelf (an invoice deleted, a hold released). Returns the units returned. */
export async function returnStock(supabase: Db, lines: StockLine[], { sold = true } = {}): Promise<number> {
  const db = stockDb(supabase)
  let returned = 0
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(Number(line.qty) || 0))
    if (!line.product_id || qty === 0) continue
    returned += await changeCounts(db, line.product_id, (product) => {
      const moved = unitsToReturn(line, product.type)
      return {
        stock: (product.stock ?? 0) + moved,
        sold_count: sold ? Math.max(0, (product.sold_count ?? 0) - qty) : (product.sold_count ?? 0),
        moved,
      }
    })
  }
  return returned
}

interface InvoiceLine extends StockLine {
  id: string
}

/** An invoice's lines as far as stock is concerned (works before migration 0019 has added stock_taken). */
export async function readInvoiceStockLines(supabase: Db, invoiceId: string): Promise<InvoiceLine[]> {
  const db = stockDb(supabase)
  const full = await db.from('invoice_items').select('id, product_id, qty, stock_taken').eq('invoice_id', invoiceId)
  if (!full.error) return (full.data ?? []) as InvoiceLine[]
  if (!isMissingColumnError(full.error)) {
    console.error('[stock] could not read invoice lines', invoiceId, full.error.message)
    return []
  }
  const basic = await db.from('invoice_items').select('id, product_id, qty').eq('invoice_id', invoiceId)
  return ((basic.data ?? []) as InvoiceLine[]).map((line) => ({ ...line, stock_taken: null }))
}

/**
 * Writes shelf fields (stock, reorder level) for any signed-in user. Row security
 * only lets managers and admins change products, but everyone may keep the
 * shelf count right, so this writes with the service key. Callers check the
 * values.
 */
export async function writeShelfFields(
  fallback: Db,
  productId: string,
  values: { stock?: number; reorder_level?: number },
): Promise<{ data: unknown; error: string | null }> {
  const { data, error } = await stockDb(fallback).from('products').update(values).eq('id', productId).select().single()
  if (error) return { data: null, error: error.message }
  return { data, error: null }
}

/** Writes what each line took. Quietly does nothing until migration 0019 has been run. */
async function recordTaken(db: Db, lines: InvoiceLine[], taken: (number | null)[]): Promise<void> {
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].product_id || taken[index] === null) continue
    const { error } = await db.from('invoice_items').update({ stock_taken: taken[index] }).eq('id', lines[index].id)
    if (error) {
      if (!isMissingColumnError(error)) console.error('[stock] could not record stock taken', error.message)
      return
    }
  }
}

/** A sale: takes the stock for an invoice's (freshly written) lines and notes on each what it took. */
export async function takeStockForInvoice(supabase: Db, invoiceId: string): Promise<void> {
  const lines = await readInvoiceStockLines(supabase, invoiceId)
  const taken = await takeStock(supabase, lines)
  await recordTaken(stockDb(supabase), lines, taken)
}

/** An invoice saved again with unchanged quantities: no stock moves, the notes move to the new lines. */
export async function keepStockForInvoice(supabase: Db, invoiceId: string, oldLines: StockLine[]): Promise<void> {
  const lines = await readInvoiceStockLines(supabase, invoiceId)
  await recordTaken(stockDb(supabase), lines, carryTaken(oldLines, lines))
}

/** The same service-key client, for the other things a sale and its reversal must change whoever is signed in. */
export function saleDb(supabase: Db): Db {
  return stockDb(supabase)
}

// ---------------------------------------------------------------------------
// Quotations: stock held while a quotation is Sent
// ---------------------------------------------------------------------------

export interface HoldResult {
  /** False until migration 0020 has added quotation_items.stock_taken; nothing is held without it. */
  supported: boolean
  held: number
  released: number
  /** Lines that could not be held in full because the shelf did not have enough. */
  short: { name: string; wanted: number; held: number }[]
}

interface QuotationLine extends StockLine {
  id: string
  name: string | null
}

async function setQuotationHold(supabase: Db, quotationId: string, mode: 'by-stage' | 'release'): Promise<HoldResult> {
  const db = stockDb(supabase)
  const result: HoldResult = { supported: true, held: 0, released: 0, short: [] }

  const { data: lines, error } = await db
    .from('quotation_items')
    .select('id, product_id, qty, name, stock_taken')
    .eq('quotation_id', quotationId)
  if (error) {
    if (!isMissingColumnError(error)) console.error('[stock] could not read quotation lines', quotationId, error.message)
    return { ...result, supported: false }
  }

  let hold = false
  if (mode === 'by-stage') {
    const { data: quotation } = await db.from('quotations').select('stage').eq('id', quotationId).maybeSingle()
    hold = holdsStock((quotation as { stage?: string } | null)?.stage)
  }

  for (const line of (lines ?? []) as QuotationLine[]) {
    const qty = Math.max(0, Math.floor(Number(line.qty) || 0))
    if (!line.product_id) continue
    const current = line.stock_taken ?? null

    if (hold && current === null && qty > 0) {
      // Mark the line first, and only move stock if this call was the one that
      // marked it: two saves at once cannot both hold the same line.
      const { data: mine } = await db.from('quotation_items').update({ stock_taken: 0 }).eq('id', line.id).is('stock_taken', null).select('id')
      if (!mine || mine.length === 0) continue
      const [moved] = await takeStock(supabase, [{ product_id: line.product_id, qty }], { sold: false })
      if (moved > 0) await db.from('quotation_items').update({ stock_taken: moved }).eq('id', line.id)
      result.held += moved
      if (moved < qty) result.short.push({ name: line.name ?? 'Item', wanted: qty, held: moved })
    } else if (!hold && current !== null) {
      const { data: mine } = await db.from('quotation_items').update({ stock_taken: null }).eq('id', line.id).eq('stock_taken', current).select('id')
      if (!mine || mine.length === 0) continue
      result.released += await returnStock(supabase, [{ product_id: line.product_id, qty: Math.max(qty, current), stock_taken: current }], { sold: false })
    }
  }
  return result
}

/**
 * Brings a quotation's hold in line with its stage: a Sent quotation holds its
 * lines, any other stage holds nothing. Safe to call again and again; call it
 * after anything that creates a quotation, changes its stage or rewrites its lines.
 */
export function syncQuotationHold(supabase: Db, quotationId: string): Promise<HoldResult> {
  return setQuotationHold(supabase, quotationId, 'by-stage')
}

/** Gives back whatever a quotation holds, whatever its stage: before its lines are rewritten, or it is deleted. */
export function releaseQuotationHold(supabase: Db, quotationId: string): Promise<HoldResult> {
  return setQuotationHold(supabase, quotationId, 'release')
}

export interface ProductHold {
  quotation_id: string
  quote_no: string | null
  units: number
  /** The lead or customer the quotation is for. */
  for_name: string | null
  owner_name: string | null
}

/**
 * The sent quotations holding units of a product, so "out of stock" can be
 * explained on the product page. Read with the service key: a salesperson sees
 * that a colleague's quotation holds the stock (number, customer, owner), not
 * the quotation itself.
 */
export async function readProductHolds(supabase: Db, productId: string): Promise<ProductHold[]> {
  const db = stockDb(supabase)
  const { data: lines, error } = await db
    .from('quotation_items')
    .select('quotation_id, stock_taken')
    .eq('product_id', productId)
    .gt('stock_taken', 0)
  if (error || !lines || lines.length === 0) return []

  const units = new Map<string, number>()
  for (const line of lines as { quotation_id: string; stock_taken: number }[]) {
    units.set(line.quotation_id, (units.get(line.quotation_id) ?? 0) + line.stock_taken)
  }

  const { data: quotations } = await db
    .from('quotations')
    .select('*, lead:leads(name), customer:customers(name), owner:profiles!quotations_created_by_fkey(name)')
    .in('id', [...units.keys()])
    .eq('stage', 'Sent')
    .order('created_at', { ascending: true })

  return ((quotations ?? []) as Record<string, any>[]).map((q) => ({
    quotation_id: q.id,
    quote_no: q.quote_no ?? null,
    units: units.get(q.id) ?? 0,
    for_name: q.lead?.name ?? q.customer?.name ?? null,
    owner_name: q.owner?.name ?? null,
  }))
}

/**
 * Reads the products behind the lines and returns those that are short (see
 * findShortfalls). Throws if the products cannot be read, so a save never goes
 * through unchecked.
 */
export async function findStockShortfalls(
  supabase: Db,
  lines: ShortfallLine[],
  alreadyHeld: { product_id?: string | null; units: number }[] = [],
): Promise<StockShortfall[]> {
  const ids = [...new Set(lines.filter((l) => l.product_id && !l.is_custom).map((l) => l.product_id as string))]
  if (ids.length === 0) return []
  const { data, error } = await supabase.from('products').select('id, name, stock, type').in('id', ids)
  if (error) throw new Error(`Could not check stock: ${error.message}`)
  return findShortfalls((data ?? []) as ShortfallProduct[], lines, alreadyHeld)
}

/**
 * An error when a line's product has been deleted, else null. Run before anything
 * is written: the header is saved, and old lines removed, before the new lines go
 * in. Throws if the products cannot be read.
 */
export async function findDeletedProducts(
  supabase: Db,
  lines: { product_id?: string | null; name?: string | null }[],
): Promise<string | null> {
  const ids = [...new Set(lines.map((line) => line.product_id).filter((id): id is string => !!id))]
  if (ids.length === 0) return null
  const { data, error } = await supabase.from('products').select('id').in('id', ids)
  if (error) throw new Error(`Could not check the products: ${error.message}`)
  return deletedProductError(lines, (data ?? []).map((product) => product.id as string))
}
