// The rules for moving stock, kept free of the database so they can be tested.
//
// A quotation holds its stock from the moment it is Sent: those units are off the
// shelf for everyone else. The hold ends when the quotation is cancelled,
// rejected, deleted or goes back to draft (the units return), or when it becomes
// an invoice (the units are sold). Deleting the invoice reopens the quotation,
// which holds the stock again until it too is cancelled or deleted.

export interface StockLine {
  product_id: string | null
  qty: number
  /** Units that actually left the shelf for this line; null on lines saved before this was recorded. */
  stock_taken?: number | null
}

/** Only a quotation that has been sent to the customer holds stock. */
export function holdsStock(stage: string | null | undefined): boolean {
  return stage === 'Sent'
}

const whole = (value: unknown): number => {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** How many units leave the shelf: never more than are on it. */
export function unitsTaken(stock: number | null | undefined, qty: number): number {
  return Math.min(whole(stock), whole(qty))
}

/**
 * How many units go back when a line is reversed. What was recorded wins. For
 * older lines with nothing recorded: made-to-order products never held stock, so
 * nothing goes back; for the rest the quantity sold does.
 */
export function unitsToReturn(line: StockLine, productType?: string | null): number {
  if (line.stock_taken !== null && line.stock_taken !== undefined) return Math.min(whole(line.stock_taken), whole(line.qty))
  if (productType === 'customized') return 0
  return whole(line.qty)
}

/** Total quantity per product (lines without a product are not stock). */
export function quantityByProduct(lines: StockLine[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const line of lines) {
    if (!line.product_id) continue
    totals.set(line.product_id, (totals.get(line.product_id) ?? 0) + whole(line.qty))
  }
  for (const [id, qty] of totals) if (qty === 0) totals.delete(id)
  return totals
}

/** True when two sets of lines sell the same quantity of the same products. */
export function sameQuantities(a: StockLine[], b: StockLine[]): boolean {
  const left = quantityByProduct(a)
  const right = quantityByProduct(b)
  if (left.size !== right.size) return false
  for (const [id, qty] of left) if (right.get(id) !== qty) return false
  return true
}

/**
 * What an invoice already accounts for, for the stock check when it is saved
 * again. These units are sold, even where the shelf could not supply them all
 * at the time, so only units beyond them need stock now.
 */
export function unitsAlreadySold(lines: StockLine[]): { product_id: string | null; units: number }[] {
  return lines.map((line) => ({ product_id: line.product_id ?? null, units: whole(line.qty) }))
}

/**
 * When an invoice is saved again with the same quantities, its lines are written
 * afresh: this carries what each product had taken over to the new lines. The
 * first line of a product gets the product's total, later lines get 0; a product
 * whose earlier lines had nothing recorded stays unrecorded (null).
 */
export function carryTaken(oldLines: StockLine[], newLines: StockLine[]): (number | null)[] {
  const taken = new Map<string, number | null>()
  for (const line of oldLines) {
    if (!line.product_id) continue
    const before = taken.get(line.product_id)
    if (line.stock_taken === null || line.stock_taken === undefined || before === null) {
      taken.set(line.product_id, null)
    } else {
      taken.set(line.product_id, (before ?? 0) + whole(line.stock_taken))
    }
  }
  const given = new Set<string>()
  return newLines.map((line) => {
    if (!line.product_id) return null
    const total = taken.get(line.product_id)
    if (total === null || total === undefined) return null
    if (given.has(line.product_id)) return 0
    given.add(line.product_id)
    return total
  })
}

export interface StockShortfall {
  name: string
  requested: number
  available: number
}

export interface ShortfallLine {
  product_id?: string | null
  qty: number
  name?: string
  is_custom?: boolean
}

export interface ShortfallProduct {
  id: string
  name: string | null
  stock: number | null
  type: string | null
}

/**
 * Which lines ask for more units than the shelf has. Customised (made-to-order)
 * items never hold stock, so they are skipped. `alreadyHeld` is what the document
 * being saved already holds: a save gives those units back first, so they count
 * as available.
 */
export function findShortfalls(
  products: ShortfallProduct[],
  lines: ShortfallLine[],
  alreadyHeld: { product_id?: string | null; units: number }[] = [],
): StockShortfall[] {
  const wanted = new Map<string, { requested: number; name: string }>()
  for (const line of lines) {
    if (!line.product_id || line.is_custom) continue
    const qty = Math.max(0, Math.floor(Number(line.qty) || 0))
    if (qty === 0) continue
    const current = wanted.get(line.product_id) ?? { requested: 0, name: line.name ?? '' }
    current.requested += qty
    wanted.set(line.product_id, current)
  }
  const held = new Map<string, number>()
  for (const line of alreadyHeld) {
    if (!line.product_id) continue
    held.set(line.product_id, (held.get(line.product_id) ?? 0) + Math.max(0, Math.floor(Number(line.units) || 0)))
  }
  const shortfalls: StockShortfall[] = []
  for (const product of products) {
    const want = wanted.get(product.id)
    if (!want || product.type === 'customized') continue
    const available = Math.max(0, Math.floor(Number(product.stock) || 0)) + (held.get(product.id) ?? 0)
    if (want.requested > available) {
      shortfalls.push({ name: product.name ?? want.name ?? 'Item', requested: want.requested, available })
    }
  }
  return shortfalls
}

/** A message the user can act on, listing every item that is short. */
export function shortfallMessage(shortfalls: StockShortfall[]): string {
  const parts = shortfalls.map((s) =>
    s.available === 0
      ? `${s.name} is out of stock`
      : `${s.name}: only ${s.available} in stock, ${s.requested} asked`,
  )
  return `Not enough stock — ${parts.join('; ')}. Add stock or reduce the quantity.`
}

/**
 * An error naming the lines whose product has been deleted from the inventory,
 * else null. An unfinished quotation is kept on the device for days, so it can
 * still list a product that is gone; the database refuses to save such a line.
 */
export function deletedProductError(
  lines: { product_id?: string | null; name?: string | null }[],
  existingIds: Iterable<string>,
): string | null {
  const existing = new Set(existingIds)
  const gone = lines.filter((line) => line.product_id && !existing.has(line.product_id))
  if (gone.length === 0) return null
  const names = [...new Set(gone.map((line) => line.name?.trim() || 'An item'))]
  return names.length === 1
    ? `${names[0]} is no longer in the inventory. Remove it from the list, then add it again or use a custom item.`
    : `These are no longer in the inventory: ${names.join(', ')}. Remove them from the list, then add them again or use custom items.`
}
