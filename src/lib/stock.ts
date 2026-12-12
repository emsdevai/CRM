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
