import 'server-only'

import { getDeliveryBucket, type DeliveryBucket } from '@/lib/delivery'
import { addDays, istDayStart, startOfMonth, todayIST } from '@/lib/utils/dates'
import type { PaymentStatus } from '@/lib/types/database'
import { isMissingColumnError, type SessionContext } from './context'

export interface DeliveryRow {
  id: string
  invoice_no: string
  invoice_date: string
  grand_total: number | null
  payment_status: PaymentStatus
  delivery_status: string
  expected_delivery_date: string | null
  delivered_at: string | null
  delivery_notes: string | null
  customer: { id: string; name: string; phone: string | null; city: string | null } | null
  salesperson: { id: string; name: string | null } | null
  items: { name: string | null; qty: number | null }[]
}

export interface DeliveryQuery {
  /** open = not yet delivered (default), delivered = completed, all = both */
  scope?: 'open' | 'delivered' | 'all'
  /** Inclusive expected-delivery-date range, YYYY-MM-DD */
  dueFrom?: string
  dueTo?: string
  /** Only orders due before this day (exclusive) — i.e. overdue when given today */
  dueBefore?: string
  /** Delivered on/after this India calendar day (delivered scope) */
  deliveredSince?: string
  customerId?: string
  limit?: number
}

export interface DeliveryResult {
  data: DeliveryRow[]
  error: string | null
  /** true when migration 0015 has not been applied yet */
  setupRequired: boolean
}

const DELIVERY_SELECT = `
  id, invoice_no, invoice_date, grand_total, payment_status,
  delivery_status, expected_delivery_date, delivered_at, delivery_notes,
  customer:customers(id, name, phone, city),
  salesperson:profiles!invoices_salesperson_id_fkey(id, name),
  items:invoice_items(name, qty)
`

export async function fetchDeliveries(
  ctx: SessionContext,
  query: DeliveryQuery = {},
): Promise<DeliveryResult> {
  const scope = query.scope ?? 'open'
  const limit = Math.min(Math.max(query.limit ?? 200, 1), 500)

  let q = ctx.supabase.from('invoices').select(DELIVERY_SELECT).limit(limit)

  if (ctx.scopeIds) q = q.in('salesperson_id', ctx.scopeIds)
  if (query.customerId) q = q.eq('customer_id', query.customerId)

  if (scope === 'open') q = q.neq('delivery_status', 'Delivered')
  if (scope === 'delivered') q = q.eq('delivery_status', 'Delivered')

  if (query.dueFrom) q = q.gte('expected_delivery_date', query.dueFrom)
  if (query.dueTo) q = q.lte('expected_delivery_date', query.dueTo)
  if (query.dueBefore) q = q.lt('expected_delivery_date', query.dueBefore)
  if (query.deliveredSince) q = q.gte('delivered_at', istDayStart(query.deliveredSince))

  q =
    scope === 'delivered'
      ? q.order('delivered_at', { ascending: false, nullsFirst: false })
      : q.order('expected_delivery_date', { ascending: true, nullsFirst: false })

  const { data, error } = await q

  if (error) {
    if (isMissingColumnError(error)) return { data: [], error: null, setupRequired: true }
    return { data: [], error: error.message, setupRequired: false }
  }

  return { data: (data ?? []) as unknown as DeliveryRow[], error: null, setupRequired: false }
}

export interface DeliverySummary {
  today: string
  counts: Record<Exclude<DeliveryBucket, 'delivered'>, number> & { deliveredThisMonth: number }
  /** Open orders, most urgent first (overdue → today → upcoming). */
  open: DeliveryRow[]
  error: string | null
  setupRequired: boolean
}

export async function fetchDeliverySummary(ctx: SessionContext): Promise<DeliverySummary> {
  const today = todayIST()

  const [openResult, deliveredResult] = await Promise.all([
    fetchDeliveries(ctx, { scope: 'open', limit: 500 }),
    fetchDeliveries(ctx, { scope: 'delivered', deliveredSince: startOfMonth(today), limit: 500 }),
  ])

  const counts = {
    overdue: 0,
    today: 0,
    this_week: 0,
    later: 0,
    unscheduled: 0,
    deliveredThisMonth: deliveredResult.data.length,
  }

  for (const row of openResult.data) {
    const bucket = getDeliveryBucket(row, today)
    if (bucket !== 'delivered') counts[bucket] += 1
  }

  return {
    today,
    counts,
    open: openResult.data,
    error: openResult.error ?? deliveredResult.error,
    setupRequired: openResult.setupRequired || deliveredResult.setupRequired,
  }
}

/** Short "2× Fedo Chair, 1× Jazz Chair +2 more" line for lists and notifications. */
export function summariseItems(items: DeliveryRow['items'], max = 2): string {
  if (!items?.length) return ''
  const shown = items
    .slice(0, max)
    .map((item) => `${item.qty ?? 1}× ${item.name ?? 'Item'}`)
    .join(', ')
  const extra = items.length - max
  return extra > 0 ? `${shown} +${extra} more` : shown
}

/** Convenience for "due in the next N days, including today". */
export function dueWithin(today: string, days: number): Pick<DeliveryQuery, 'dueFrom' | 'dueTo'> {
  return { dueFrom: today, dueTo: addDays(today, days) }
}
