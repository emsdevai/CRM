// Finds the catalogue product a custom line is really about, so that typing a
// product in as a custom item does not escape the discount limits. Import-free
// so it can be tested.

export interface CatalogueProduct {
  id: string
  name: string | null
  sku: string | null
  price: number | null
  type?: string | null
}

export interface CustomLine {
  name?: string | null
  sku?: string | null
}

const words = (value: string | null | undefined): string[] =>
  (value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

const squash = (value: string | null | undefined): string => words(value).join('')
const sorted = (value: string | null | undefined): string => words(value).sort().join(' ')

/**
 * The product with the same name or product code as the line, ignoring capitals,
 * spaces, punctuation and word order. Only the whole name counts: "Installation
 * of Royal Sofa" is not the sofa. Made-to-order products are one-off prices, so
 * they are skipped. When several products share the name, the cheapest is used.
 */
export function findCatalogueMatch<T extends CatalogueProduct>(line: CustomLine, products: T[]): T | null {
  const name = squash(line.name)
  const nameWords = sorted(line.name)
  const sku = squash(line.sku)
  let best: T | null = null
  for (const product of products) {
    if (product.type === 'customized' || !(Number(product.price) > 0)) continue
    const productSku = squash(product.sku)
    const same =
      (name !== '' && (name === squash(product.name) || nameWords === sorted(product.name) || name === productSku)) ||
      (sku !== '' && sku === productSku)
    if (same && (!best || Number(product.price) < Number(best.price))) best = product
  }
  return best
}
