import 'server-only'

import { getDeliveryBucket, dueLabel } from '@/lib/delivery'
import { quotationLabel } from '@/lib/quotation'
import { addDays, formatDay12, istDayStart, toISTDate, todayIST } from '@/lib/utils/dates'
import { formatCurrency } from '@/lib/utils'
import { canOpen, tabOfPath } from '@/lib/access'
import { getCurrentAccess } from './access'
import type { SessionContext } from './context'
import { fetchDeliveries, summariseItems } from './deliveries'

export type NotificationSeverity = 'critical' | 'warning' | 'info'

export type NotificationKind =
  | 'delivery_overdue'
  | 'delivery_today'
  | 'delivery_upcoming'
  | 'delivered'
  | 'approval'
  | 'payment'
  | 'quotation_followup'
  | 'new_invoice'
  | 'new_quotation'
  | 'low_stock'

export interface AppNotification {
  /** Stable across requests, so "read" state can be remembered on the device. */
  id: string
  kind: NotificationKind
  severity: NotificationSeverity
  title: string
  body: string
  href: string
  /** ISO timestamp or YYYY-MM-DD the notification refers to */
  at: string
}

export interface NotificationFeed {
  generatedAt: string
  items: AppNotification[]
}

const SEVERITY_ORDER: Record<NotificationSeverity, number> = { critical: 0, warning: 1, info: 2 }

/** How far ahead "upcoming delivery" reminders look, in days. */
const UPCOMING_WINDOW_DAYS = 3
/** A sent quotation with no decision after this many days needs a follow-up. */
const QUOTATION_FOLLOWUP_DAYS = 5
/** An unpaid invoice older than this is flagged. */
const PAYMENT_REMINDER_DAYS = 7
/** "Recent activity" window for new invoices / quotations / completed deliveries. */
const RECENT_ACTIVITY_DAYS = 2

type Row = Record<string, any>

/**
 * Builds the caller's notification feed from live data. Nothing is stored:
 * a notification disappears by itself as soon as the underlying work is done
 * (order delivered, payment received, quotation approved…).
 *
 * Each source is isolated — one failing query never empties the whole feed.
 */
export async function buildNotificationFeed(ctx: SessionContext): Promise<NotificationFeed> {
  const today = todayIST()
  const isManagerUp = ctx.profile.role !== 'salesperson'
  const recentSince = istDayStart(addDays(today, -RECENT_ACTIVITY_DAYS))

  const scoped = <T extends { in: (column: string, values: string[]) => T }>(query: T, column: string): T =>
    ctx.scopeIds ? query.in(column, ctx.scopeIds) : query

  const sources: Promise<AppNotification[]>[] = [
    // ── Deliveries: overdue, due today, due soon ────────────────────────────
    (async () => {
      const { data } = await fetchDeliveries(ctx, {
        scope: 'open',
        dueTo: addDays(today, UPCOMING_WINDOW_DAYS),
        limit: 100,
      })
      return data.map((row): AppNotification => {
        const bucket = getDeliveryBucket(row, today)
        const who = row.customer?.name ?? 'Customer'
        const items = summariseItems(row.items)
        const due = row.expected_delivery_date as string
        const base = {
          href: `/invoices/${row.id}`,
          at: due,
          body: [items, `ordered ${formatDay12(toISTDate(row.invoice_date))}`, row.delivery_status]
            .filter(Boolean)
            .join(' · '),
        }
        if (bucket === 'overdue') {
          return {
            ...base,
            id: `delivery-overdue:${row.id}:${due}`,
            kind: 'delivery_overdue',
            severity: 'critical',
            title: `Delivery ${dueLabel(due, today).toLowerCase()} — ${who} (${row.invoice_no})`,
          }
        }
        if (bucket === 'today') {
          return {
            ...base,
            id: `delivery-today:${row.id}:${due}`,
            kind: 'delivery_today',
            severity: 'warning',
            title: `Delivery due today — ${who} (${row.invoice_no})`,
          }
        }
        return {
          ...base,
          id: `delivery-upcoming:${row.id}:${due}`,
          kind: 'delivery_upcoming',
          severity: 'info',
          title: `Delivery ${dueLabel(due, today).toLowerCase()} — ${who} (${row.invoice_no})`,
        }
      })
    })(),

    // ── Deliveries completed recently ──────────────────────────────────────
    (async () => {
      const { data } = await fetchDeliveries(ctx, {
        scope: 'delivered',
        deliveredSince: addDays(today, -RECENT_ACTIVITY_DAYS),
        limit: 20,
      })
      return data
        .filter((row) => row.delivered_at)
        .map((row): AppNotification => ({
          id: `delivered:${row.id}`,
          kind: 'delivered',
          severity: 'info',
          title: `Delivered — ${row.customer?.name ?? 'Customer'} (${row.invoice_no})`,
          body: [summariseItems(row.items), `ordered ${formatDay12(toISTDate(row.invoice_date))}`]
            .filter(Boolean)
            .join(' · '),
          href: `/invoices/${row.id}`,
          at: row.delivered_at as string,
        }))
    })(),

    // ── Quotations waiting for this user's approval ────────────────────────
    (async () => {
      if (!isManagerUp) return []
      let query = ctx.supabase
        .from('quotations')
        .select('*, lead:leads(name), customer:customers(name), creator:profiles!quotations_created_by_fkey(name)')
        .eq('stage', 'Pending Approval')
        .order('created_at', { ascending: false })
        .limit(20)
      if (ctx.profile.role === 'manager') query = query.eq('approval_required_from', ctx.userId)
      const { data } = await query
      return ((data ?? []) as Row[]).map((q): AppNotification => ({
        id: `approval:${q.id}`,
        kind: 'approval',
        severity: 'warning',
        title: `Approval needed — Quotation ${quotationLabel(q as { id: string })}`,
        body: [
          q.customer?.name ?? q.lead?.name,
          formatCurrency(q.grand_total ?? 0),
          q.creator?.name ? `by ${q.creator.name}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        href: `/quotations/${q.id}`,
        at: q.created_at,
      }))
    })(),

    // ── Unpaid invoices older than a week ──────────────────────────────────
    (async () => {
      const query = scoped(
        ctx.supabase
          .from('invoices')
          .select('id, invoice_no, invoice_date, grand_total, payment_status, customer:customers(name)')
          .neq('payment_status', 'Paid')
          .lt('invoice_date', istDayStart(addDays(today, -PAYMENT_REMINDER_DAYS)))
          .order('invoice_date', { ascending: true })
          .limit(15),
        'salesperson_id',
      )
      const { data } = await query
      return ((data ?? []) as Row[]).map((inv): AppNotification => ({
        id: `payment:${inv.id}:${inv.payment_status}`,
        kind: 'payment',
        severity: 'warning',
        title: `Payment ${inv.payment_status === 'Partially Paid' ? 'partly received' : 'pending'} — ${inv.customer?.name ?? 'Customer'} (${inv.invoice_no})`,
        body: `${formatCurrency(inv.grand_total ?? 0)} · invoiced ${formatDay12(toISTDate(inv.invoice_date))}`,
        href: `/invoices/${inv.id}`,
        at: inv.invoice_date,
      }))
    })(),

    // ── Sent quotations with no decision yet ───────────────────────────────
    (async () => {
      const query = scoped(
        ctx.supabase
          .from('quotations')
          .select('*, lead:leads(name), customer:customers(name)')
          .eq('stage', 'Sent')
          .lt('updated_at', istDayStart(addDays(today, -QUOTATION_FOLLOWUP_DAYS)))
          .order('updated_at', { ascending: true })
          .limit(15),
        'created_by',
      )
      const { data } = await query
      return ((data ?? []) as Row[]).map((q): AppNotification => ({
        id: `quotation-followup:${q.id}`,
        kind: 'quotation_followup',
        severity: 'info',
        title: `Follow up — Quotation ${quotationLabel(q as { id: string })}`,
        body: [
          q.customer?.name ?? q.lead?.name,
          formatCurrency(q.grand_total ?? 0),
          `sent ${formatDay12(toISTDate(q.updated_at))}, not converted yet`,
        ]
          .filter(Boolean)
          .join(' · '),
        href: `/quotations/${q.id}`,
        at: q.updated_at,
      }))
    })(),

    // ── New invoices (recent orders) ───────────────────────────────────────
    (async () => {
      const query = scoped(
        ctx.supabase
          .from('invoices')
          .select('id, invoice_no, invoice_date, created_at, grand_total, customer:customers(name), salesperson:profiles!invoices_salesperson_id_fkey(name)')
          .gte('created_at', recentSince)
          .order('created_at', { ascending: false })
          .limit(10),
        'salesperson_id',
      )
      const { data } = await query
      return ((data ?? []) as Row[]).map((inv): AppNotification => ({
        id: `new-invoice:${inv.id}`,
        kind: 'new_invoice',
        severity: 'info',
        title: `New order — ${inv.customer?.name ?? 'Customer'} (${inv.invoice_no})`,
        body: [formatCurrency(inv.grand_total ?? 0), inv.salesperson?.name ? `by ${inv.salesperson.name}` : null]
          .filter(Boolean)
          .join(' · '),
        href: `/invoices/${inv.id}`,
        at: inv.created_at ?? inv.invoice_date,
      }))
    })(),

    // ── New quotations ─────────────────────────────────────────────────────
    (async () => {
      const query = scoped(
        ctx.supabase
          .from('quotations')
          .select('*, lead:leads(name), customer:customers(name)')
          .gte('created_at', recentSince)
          .in('stage', ['Draft', 'Sent'])
          .order('created_at', { ascending: false })
          .limit(10),
        'created_by',
      )
      const { data } = await query
      return ((data ?? []) as Row[]).map((q): AppNotification => ({
        id: `new-quotation:${q.id}`,
        kind: 'new_quotation',
        severity: 'info',
        title: `Quotation ${quotationLabel(q as { id: string })} created`,
        body: [q.customer?.name ?? q.lead?.name, formatCurrency(q.grand_total ?? 0), q.stage]
          .filter(Boolean)
          .join(' · '),
        href: `/quotations/${q.id}`,
        at: q.created_at,
      }))
    })(),

    // ── Low stock (managers and admins) ────────────────────────────────────
    (async () => {
      if (!isManagerUp) return []
      // PostgREST cannot compare two columns, so fetch the lowest stock rows and filter here.
      const { data } = await ctx.supabase
        .from('products')
        .select('id, name, sku, stock, reorder_level')
        .order('stock', { ascending: true })
        .limit(60)
      return ((data ?? []) as Row[])
        .filter((p) => (p.stock ?? 0) <= (p.reorder_level ?? 0))
        .slice(0, 10)
        .map((p): AppNotification => ({
          id: `low-stock:${p.id}:${p.stock}`,
          kind: 'low_stock',
          severity: (p.stock ?? 0) <= 0 ? 'warning' : 'info',
          title: (p.stock ?? 0) <= 0 ? `Out of stock — ${p.name}` : `Low stock — ${p.name}`,
          body: `${p.stock ?? 0} left · reorder level ${p.reorder_level ?? 0} · ${p.sku}`,
          href: `/inventory/${p.id}`,
          at: today,
        }))
    })(),
  ]

  const settled = await Promise.allSettled(sources)
  // Only what leads to a tab this person has.
  const current = await getCurrentAccess()
  const items = settled
    .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    .filter((item) => {
      const tab = tabOfPath(item.href)
      return current !== null && (tab === null || canOpen(current.access, tab))
    })

  items.sort((a, b) => {
    const bySeverity = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    if (bySeverity !== 0) return bySeverity
    // Deliveries: nearest date first. Everything else: newest first.
    const deliveryKinds = ['delivery_overdue', 'delivery_today', 'delivery_upcoming']
    if (deliveryKinds.includes(a.kind) && deliveryKinds.includes(b.kind)) return a.at.localeCompare(b.at)
    return b.at.localeCompare(a.at)
  })

  return { generatedAt: new Date().toISOString(), items: items.slice(0, 60) }
}
