/**
 * Which products an offer applies to. Each level is optional: an empty level
 * means "all" at that level, so an offer for a category with no subcategory
 * covers every subcategory and material in it.
 */
export interface OfferScope {
  category?: string | null
  subcategory?: string | null
  family?: string | null
}

export function offerAppliesTo(offer: OfferScope, product: OfferScope): boolean {
  return (
    (!offer.category || offer.category === product.category) &&
    (!offer.subcategory || offer.subcategory === product.subcategory) &&
    (!offer.family || offer.family === product.family)
  )
}

/** A short label for the scope, e.g. "Living Room › Sofa · Wooden". Empty when it covers everything. */
export function offerScopeLabel(offer: OfferScope): string {
  const parts = [offer.category, offer.subcategory].filter(Boolean).join(' › ')
  return [parts, offer.family].filter(Boolean).join(' · ')
}
