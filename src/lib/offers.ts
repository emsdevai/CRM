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

export interface OfferDiscount {
  discount_type?: string | null
  discount_value?: number | null
}

/** The offer's discount as a percentage of the price: 0 when it has none, never above 100. */
export function offerDiscountPct(offer: OfferDiscount, price: number): number {
  const value = Number(offer.discount_value ?? 0)
  if (!Number.isFinite(value) || value <= 0) return 0
  if (offer.discount_type === 'percentage') return Math.min(value, 100)
  if (offer.discount_type === 'flat' && price > 0) return Math.min(Math.round((value / price) * 10000) / 100, 100)
  return 0
}

/**
 * The offer to use for a product, or null. An offer that gives a discount beats
 * one that is only an announcement; then the narrowest scope wins, then the
 * bigger discount, then the first in the list (the newest).
 */
export function bestOffer<T extends OfferScope & OfferDiscount>(offers: T[], product: OfferScope & { price: number }): T | null {
  const rank = (offer: T) => {
    const pct = offerDiscountPct(offer, product.price)
    const levels = [offer.category, offer.subcategory, offer.family].filter(Boolean).length
    return [pct > 0 ? 1 : 0, levels, pct]
  }
  let best: { offer: T; rank: number[] } | null = null
  for (const offer of offers) {
    if (!offerAppliesTo(offer, product)) continue
    const next = rank(offer)
    const current = best?.rank
    const difference = current ? next.map((value, i) => value - current[i]).find((d) => d !== 0) ?? 0 : 1
    if (difference > 0) best = { offer, rank: next }
  }
  return best?.offer ?? null
}
