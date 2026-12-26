import 'server-only'

import type { createClient } from '@/lib/supabase/server'
import { findCatalogueMatch, type CatalogueProduct } from '@/lib/catalogue-match'

type Db = Awaited<ReturnType<typeof createClient>>

const COLUMNS = 'id, name, sku, price, type'
const PAGE = 1000 // Supabase returns at most this many rows at a time

async function readProducts(supabase: Db, ids: string[] | 'all'): Promise<CatalogueProduct[]> {
  const products: CatalogueProduct[] = []
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from('products').select(COLUMNS).order('id').range(from, from + PAGE - 1)
    if (ids !== 'all') query = query.in('id', ids)
    const { data, error } = await query
    if (error) throw new Error(`Could not check catalogue prices: ${error.message}`)
    products.push(...((data ?? []) as CatalogueProduct[]))
    if ((data ?? []).length < PAGE) return products
  }
}

/**
 * Adds the current catalogue price to each line, for the discount rules. A custom
 * line gets the price of the catalogue product it is named after, if there is
 * one. Always read here, never taken from the browser. Throws if the prices
 * cannot be read, so a save never goes through unchecked.
 */
export async function withCataloguePrices<T extends { product_id?: string | null; name?: string | null; sku?: string | null }>(
  supabase: Db,
  lines: T[],
): Promise<(T & { catalogue_price: number | null })[]> {
  const ids = [...new Set(lines.map((line) => line.product_id).filter((id): id is string => !!id))]
  const hasCustom = lines.some((line) => !line.product_id)
  // Names are compared loosely, which the database cannot do, so a custom line needs the whole list.
  const products = hasCustom ? await readProducts(supabase, 'all') : ids.length > 0 ? await readProducts(supabase, ids) : []
  const byId = new Map(products.map((product) => [product.id, product]))
  return lines.map((line) => {
    const product = line.product_id ? byId.get(line.product_id) : findCatalogueMatch(line, products)
    return { ...line, catalogue_price: product ? Number(product.price ?? 0) : null }
  })
}
