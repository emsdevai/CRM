// Who may move a quotation to which stage, and when a discount needs approval.
// Kept free of the database so it can be tested; the server actions call these
// and never decide a stage themselves.

export type Stage = 'Draft' | 'Pending Approval' | 'Sent' | 'Converted' | 'Rejected'

export interface DiscountRule {
  max_pct: number
  requires_approval_above: number
}

/** The person making the change, with the discount rule that applies to them. */
export interface Actor {
  id: string
  role: string
  rule: DiscountRule
}

export interface DiscountLine {
  product_id?: string | null
  name?: string | null
  sku?: string | null
  qty: number
  unit_price: number
  discount_pct: number
  /** The product's price in the catalogue; empty for a custom item that is not in it. */
  catalogue_price?: number | null
}

/** A salesperson's discount above this goes to an admin rather than their manager. */
export const MANAGER_APPROVAL_LIMIT = 15

const isManagerUp = (role: string) => role === 'admin' || role === 'manager'

const limit = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** The highest discount this person can give without anyone else's approval. */
export function ownDiscountLimit(actor: Pick<Actor, 'role' | 'rule'>): number {
  if (actor.role === 'admin') return 100
  return Math.min(limit(actor.rule.max_pct), limit(actor.rule.requires_approval_above))
}

/** An error when a line's discount, price or quantity is not a possible number, else null. */
export function invalidLine(lines: Pick<DiscountLine, 'name' | 'qty' | 'unit_price' | 'discount_pct'>[]): string | null {
  const within = (value: unknown, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
  for (const line of lines) {
    const name = line.name || 'an item'
    if (!within(line.discount_pct, 100)) return `The discount on ${name} must be between 0 and 100%`
    if (!within(line.unit_price, Infinity)) return `The price of ${name} must be 0 or more`
    if (!within(line.qty, Infinity)) return `The quantity of ${name} must be 0 or more`
  }
  return null
}

/**
 * What a line really gives away, in percent: a price below the catalogue counts
 * as discount, on top of the discount entered. Pricing above the catalogue never
 * hides an entered discount.
 */
export function effectiveDiscount(line: Pick<DiscountLine, 'unit_price' | 'discount_pct' | 'catalogue_price'>): number {
  const entered = Number(line.discount_pct ?? 0)
  const catalogue = Number(line.catalogue_price ?? 0)
  if (!(catalogue > 0)) return entered
  const paid = Number(line.unit_price ?? 0) * (1 - entered / 100)
  return Math.max(entered, Math.round((1 - paid / catalogue) * 10000) / 100)
}

export function highestDiscount(lines: Pick<DiscountLine, 'unit_price' | 'discount_pct' | 'catalogue_price'>[]): number {
  return Math.max(0, ...lines.map(effectiveDiscount))
}

export function needsApproval(actor: Pick<Actor, 'role' | 'rule'>, maxDiscount: number): boolean {
  return !(maxDiscount <= ownDiscountLimit(actor))
}

/** Whether a request goes to the person's own manager or to an admin. */
export function approvalLevel(role: string, managerId: string | null | undefined, maxDiscount: number): 'manager' | 'admin' {
  return role === 'salesperson' && !!managerId && maxDiscount <= MANAGER_APPROVAL_LIMIT ? 'manager' : 'admin'
}

export type StageAction = 'submit' | 'send' | 'approve' | 'reject'

export type StageDecision = { to: Stage; error?: undefined } | { to?: undefined; error: string }

/**
 * Decides one stage change. Cancelling and converting have their own checks in
 * their actions; everything else that moves a quotation goes through here.
 */
export function decideStageChange(input: {
  action: StageAction
  stage: string
  createdBy: string | null
  maxDiscount: number
  actor: Actor
}): StageDecision {
  const { action, stage, createdBy, maxDiscount, actor } = input
  const isOwn = createdBy === actor.id

  if (action === 'submit' || action === 'send') {
    if (!isOwn && !isManagerUp(actor.role)) return { error: 'You can only change quotations you created' }
    if (stage !== 'Draft') return { error: `Only a Draft can be ${action === 'send' ? 'marked as sent' : 'submitted for approval'}. This quotation is ${stage}.` }
    if (action === 'submit') return { to: 'Pending Approval' }
    if (needsApproval(actor, maxDiscount)) {
      return { error: `A ${maxDiscount}% discount (counting prices below the catalogue) is above your ${ownDiscountLimit(actor)}% limit. Submit the quotation for approval instead.` }
    }
    return { to: 'Sent' }
  }

  if (!isManagerUp(actor.role)) return { error: 'Insufficient permissions' }
  if (stage !== 'Pending Approval') {
    return { error: `Only a quotation waiting for approval can be ${action === 'approve' ? 'approved' : 'rejected'}. This one is ${stage}.` }
  }
  if (action === 'reject') return { to: 'Rejected' }

  // What someone may send on their own authority they may also approve. Above
  // that, a manager can approve other people's up to their maximum, not their own.
  if (needsApproval(actor, maxDiscount)) {
    if (isOwn) return { error: `An admin has to approve your own quotation above ${ownDiscountLimit(actor)}%` }
    if (!(maxDiscount <= limit(actor.rule.max_pct))) {
      return { error: `A ${maxDiscount}% discount (counting prices below the catalogue) is above the ${limit(actor.rule.max_pct)}% you can approve. An admin has to approve it.` }
    }
  }
  return { to: 'Sent' }
}

/**
 * Whether an edit gives more discount than the person may give and more than the
 * quotation already had. A line keeps its earlier approval while it is the same
 * product with no more units, no lower price and no higher discount. The lines in
 * `after` carry catalogue prices; a later catalogue change does not undo approval.
 */
export function exceedsApproved(actor: Pick<Actor, 'role' | 'rule'>, before: DiscountLine[], after: DiscountLine[]): boolean {
  const key = (line: DiscountLine) => line.product_id ?? `custom:${line.name ?? ''}`
  const unused = [...before]
  return after.some((line) => {
    if (!needsApproval(actor, effectiveDiscount(line))) return false
    const match = unused.findIndex(
      (old) =>
        key(old) === key(line) &&
        Number(line.discount_pct) <= Number(old.discount_pct) &&
        Number(line.qty) <= Number(old.qty) &&
        Number(line.unit_price) >= Number(old.unit_price),
    )
    if (match === -1) return true
    unused.splice(match, 1)
    return false
  })
}

/** The stage a quotation has after its lines are edited. */
export function stageAfterEdit(input: {
  stage: string
  actor: Pick<Actor, 'role' | 'rule'>
  before: DiscountLine[]
  after: DiscountLine[]
}): StageDecision {
  const stage = input.stage as Stage
  // A Draft or pending one is checked when it is sent or approved.
  if (stage !== 'Sent' && stage !== 'Converted') return { to: stage }
  if (!exceedsApproved(input.actor, input.before, input.after)) return { to: stage }
  if (stage === 'Converted') {
    return { error: `This quotation is already an invoice. Only an admin can raise its discount above your ${ownDiscountLimit(input.actor)}% limit.` }
  }
  return { to: 'Pending Approval' }
}

/**
 * An error when an invoice edit gives more discount than the person may give, or
 * null. An invoice has no approval step, so it is refused rather than sent for
 * approval; the discount the invoice already has can stay.
 */
export function invoiceDiscountError(actor: Pick<Actor, 'role' | 'rule'>, before: DiscountLine[], after: DiscountLine[]): string | null {
  const invalid = invalidLine(after)
  if (invalid) return invalid
  if (!exceedsApproved(actor, before, after)) return null
  const who = actor.role === 'salesperson' ? 'your manager or an admin' : 'an admin'
  return `You can give up to ${ownDiscountLimit(actor)}% discount on an invoice, counting prices below the catalogue. Lines with an approved discount above that cannot get more units, a lower price or more discount. Ask ${who} to make this change.`
}
