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
  qty: number
  unit_price: number
  discount_pct: number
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

/** An error when a line's discount is not a number from 0 to 100, else null. */
export function invalidDiscount(lines: { name?: string | null; discount_pct: number }[]): string | null {
  const bad = lines.find((line) => {
    const pct = line.discount_pct as unknown
    return typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100
  })
  return bad ? `The discount on ${bad.name || 'an item'} must be between 0 and 100%` : null
}

export function highestDiscount(lines: { discount_pct: number | null }[]): number {
  return Math.max(0, ...lines.map((line) => Number(line.discount_pct ?? 0)))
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
      return { error: `A ${maxDiscount}% discount is above your ${ownDiscountLimit(actor)}% limit. Submit the quotation for approval instead.` }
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
      return { error: `A ${maxDiscount}% discount is above the ${limit(actor.rule.max_pct)}% you can approve. An admin has to approve it.` }
    }
  }
  return { to: 'Sent' }
}

/**
 * Whether an edit gives more discount than the person may give and more than the
 * quotation already had. A line keeps its earlier approval while it is the same
 * product with no more units, no lower price and no higher discount.
 */
export function exceedsApproved(actor: Pick<Actor, 'role' | 'rule'>, before: DiscountLine[], after: DiscountLine[]): boolean {
  const key = (line: DiscountLine) => line.product_id ?? `custom:${line.name ?? ''}`
  const unused = [...before]
  return after.some((line) => {
    if (!needsApproval(actor, line.discount_pct)) return false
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
  const invalid = invalidDiscount(after)
  if (invalid) return invalid
  if (!exceedsApproved(actor, before, after)) return null
  const who = actor.role === 'salesperson' ? 'your manager or an admin' : 'an admin'
  return `You can give up to ${ownDiscountLimit(actor)}% discount on an invoice. Lines with an approved discount above that cannot get more units, a lower price or more discount. Ask ${who} to make this change.`
}
