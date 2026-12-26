import 'server-only'

import type { createClient } from '@/lib/supabase/server'

type Db = Awaited<ReturnType<typeof createClient>>

/**
 * Adds each product's current catalogue price to its line, for the discount
 * rules. Always read here, never taken from the browser. Throws if the prices
 * cannot be read, so a save never goes through unchecked.
 */
export async function withCataloguePrices<T extends { product_id?: string | null }>(
  supabase: Db,
  lines: T[],
): Promise<(T & { catalogue_price: number | null })[]> {
  const ids = [...new Set(lines.map((line) => line.product_id).filter((id): id is string => !!id))]
  const prices = new Map<string, number>()
  if (ids.length > 0) {
    const { data, error } = await supabase.from('products').select('id, price').in('id', ids)
    if (error) throw new Error(`Could not check catalogue prices: ${error.message}`)
    for (const product of (data ?? []) as { id: string; price: number | null }[]) prices.set(product.id, Number(product.price ?? 0))
  }
  return lines.map((line) => ({ ...line, catalogue_price: line.product_id ? (prices.get(line.product_id) ?? null) : null }))
}
