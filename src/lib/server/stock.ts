import 'server-only'

import { createServerClient } from '@supabase/ssr'
import type { createClient } from '@/lib/supabase/server'
import { isMissingColumnError } from '@/lib/server/context'
import { carryTaken, unitsTaken, unitsToReturn, type StockLine } from '@/lib/stock'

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

/** Takes each line's quantity off the shelf. Returns, per line, the units that actually left it. */
export async function takeStock(supabase: Db, lines: StockLine[]): Promise<number[]> {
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
        return { stock: (product.stock ?? 0) - moved, sold_count: (product.sold_count ?? 0) + qty, moved }
      }),
    )
  }
  return taken
}

/** Puts lines back on the shelf (an invoice deleted, or about to be re-counted). Returns the units returned. */
export async function returnStock(supabase: Db, lines: StockLine[]): Promise<number> {
  const db = stockDb(supabase)
  let returned = 0
  for (const line of lines) {
    const qty = Math.max(0, Math.floor(Number(line.qty) || 0))
    if (!line.product_id || qty === 0) continue
    returned += await changeCounts(db, line.product_id, (product) => {
      const moved = unitsToReturn(line, product.type)
      return {
        stock: (product.stock ?? 0) + moved,
        sold_count: Math.max(0, (product.sold_count ?? 0) - qty),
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
