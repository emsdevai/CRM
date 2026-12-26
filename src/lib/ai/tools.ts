import 'server-only'

import type { AssistantTool as AssistantToolDefinition, ToolOutcome } from '@/lib/ai/openai-chat'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { LEAD_STAGES, PAYMENT_STATUSES, QUOTATION_STAGES } from '@/lib/constants'
import { cleanLeadDraft } from '@/lib/ai/lead-draft'
import { canEditLead, LEAD_VIEW_ONLY_MESSAGE } from '@/lib/lead-access'
import { getStaffDirectory } from '@/lib/server/staff-directory'
import { WRITE_TOOLS } from '@/lib/ai/write-tools'
import { HR_TOOLS } from '@/lib/ai/hr-tools'
import { SETUP_TOOLS } from '@/lib/ai/setup-tools'
import { canOpenAny, type Access, type TabKey } from '@/lib/access'
import { getCurrentAccess, NO_TAB_ACCESS } from '@/lib/server/access'
import { getLists } from '@/lib/server/lists'
import { DELIVERY_STATUSES, daysUntilDue, getDeliveryBucket } from '@/lib/delivery'
import { quotationLabel } from '@/lib/quotation'
import type { SessionContext } from '@/lib/server/context'
import { fetchDeliveries, fetchDeliverySummary, type DeliveryRow } from '@/lib/server/deliveries'
import {
  addDays,
  daysBetween,
  istDayStart,
  startOfFinancialYear,
  startOfMonth,
  toISTDate,
  todayIST,
} from '@/lib/utils/dates'

// =============================================================================
// Tools the CRM assistant can call.
//
// Rules every tool follows:
//   • The lookup tools in this file are read-only. What the assistant can
//     change: leads (create_lead, update_lead, here) and customers, quotations,
//     invoices and products (lib/ai/write-tools.ts), leave and attendance
//     (lib/ai/hr-tools.ts), orders and the drop-down lists (setup-tools.ts).
//     Those go through the same
//     rules as the screens, and the assistant can never delete anything.
//   • Runs on the caller's own Supabase session, so Row Level Security applies,
//     and additionally filters by `ctx.scopeIds` (own / team / everything).
//     Leads are the exception: everyone on the staff can see every lead.
//   • Input is validated with zod before anything touches the database.
//   • Output is small, flat JSON — amounts in rupees, dates as YYYY-MM-DD (India).
//   • Product cost and margin are never returned to salespersons.
// =============================================================================

type Row = Record<string, any>

const MAX_ROWS = 50
const PAGE_SIZE = 1000
const MAX_SCAN_ROWS = 10_000

const dateField = (description: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .describe(`${description} Format YYYY-MM-DD, India time.`)

const limitField = z
  .number()
  .int()
  .min(1)
  .max(MAX_ROWS)
  .optional()
  .describe(`Maximum rows to return (default 20, max ${MAX_ROWS}).`)

const textField = (description: string) => z.string().trim().min(1).max(80).describe(description)

/**
 * PostgREST treats , ( ) " \ as filter syntax and % * as wildcards. Each one becomes
 * `_` (match any single character), so free text can never change the filter, yet
 * a name like "Sharma, R. (Hiran Magri)" still matches itself.
 */
function likePattern(input: string): string {
  return `%${input.trim().replace(/[,()%*\\"]/g, '_')}%`
}

const round = (value: number) => Math.round(value * 100) / 100

/** Half-open UTC range covering India calendar days [from, to]. */
function dayRange(from?: string, to?: string) {
  return {
    gte: from ? istDayStart(from) : undefined,
    lt: to ? istDayStart(addDays(to, 1)) : undefined,
  }
}

/** Reads every matching row in pages (PostgREST caps one response at 1000 rows). */
async function fetchAll(
  build: () => any,
): Promise<{ rows: Row[]; truncated: boolean; error: string | null }> {
  const rows: Row[] = []
  for (let from = 0; from < MAX_SCAN_ROWS; from += PAGE_SIZE) {
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1)
    if (error) return { rows, truncated: false, error: error.message }
    rows.push(...((data ?? []) as Row[]))
    if (!data || data.length < PAGE_SIZE) return { rows, truncated: false, error: null }
  }
  return { rows, truncated: true, error: null }
}

async function customerIdsByName(ctx: SessionContext, name: string): Promise<string[]> {
  const pattern = likePattern(name)
  const { data } = await ctx.supabase
    .from('customers')
    .select('id')
    .or(`name.ilike.${pattern},phone.ilike.${pattern},customer_number.ilike.${pattern}`)
    .limit(50)
  return ((data ?? []) as Row[]).map((row) => row.id as string)
}

function shapeDelivery(row: DeliveryRow, today: string) {
  return {
    invoice_no: row.invoice_no,
    customer: row.customer?.name ?? null,
    customer_phone: row.customer?.phone ?? null,
    city: row.customer?.city ?? null,
    items: row.items.map((item) => `${item.qty ?? 1} x ${item.name ?? 'Item'}`),
    ordered_on: toISTDate(row.invoice_date),
    expected_delivery_date: row.expected_delivery_date,
    days_until_due:
      row.delivery_status !== 'Delivered' && row.expected_delivery_date
        ? daysUntilDue(row.expected_delivery_date, today)
        : null,
    urgency: getDeliveryBucket(row, today),
    delivery_status: row.delivery_status,
    delivered_on: row.delivered_at ? toISTDate(row.delivered_at) : null,
    delivery_notes: row.delivery_notes,
    payment_status: row.payment_status,
    amount: row.grand_total ?? 0,
    salesperson: row.salesperson?.name ?? null,
    invoice_id: row.id,
    link: `/invoices/${row.id}`,
  }
}

// -----------------------------------------------------------------------------
// Tool implementations
// -----------------------------------------------------------------------------

interface AssistantTool<Schema extends z.ZodType, Name extends string = string> {
  name: Name
  /** Shown to the user while the tool runs. */
  label: string
  description: string
  schema: Schema
  run: (ctx: SessionContext, input: z.output<Schema>) => Promise<unknown>
}

function defineTool<Schema extends z.ZodType, const Name extends string>(tool: AssistantTool<Schema, Name>): AssistantTool<Schema, Name> {
  return tool
}

const getBusinessOverview = defineTool({
  name: 'get_business_overview',
  label: 'Looking at the business overview',
  description:
    "One-call snapshot of the business right now: delivery counts (overdue / today / this week / upcoming) with the most urgent orders, revenue this month vs last month and this financial year, outstanding payments, open quotations by stage, lead pipeline by stage, and low-stock count. Use for general questions like 'how is business', 'what needs attention today', or 'give me the statistics'.",
  schema: z.object({}).strict(),
  async run(ctx) {
    const today = todayIST()
    const monthStart = startOfMonth(today)
    const lastMonthStart = startOfMonth(addDays(monthStart, -1))
    const fyStart = startOfFinancialYear(today)

    const scopeInvoices = (query: any) => (ctx.scopeIds ? query.in('salesperson_id', ctx.scopeIds) : query)

    const [deliveries, unpaid, invoices, quotations, leads, products] = await Promise.all([
      fetchDeliverySummary(ctx),
      fetchAll(() =>
        scopeInvoices(
          ctx.supabase
            .from('invoices')
            .select('grand_total, payment_status')
            .neq('payment_status', 'Paid')
            .order('invoice_date', { ascending: true }),
        ),
      ),
      fetchAll(() =>
        scopeInvoices(
          ctx.supabase
            .from('invoices')
            .select('grand_total, payment_status, invoice_date')
            .gte('invoice_date', istDayStart(fyStart < lastMonthStart ? fyStart : lastMonthStart))
            .order('invoice_date', { ascending: true }),
        ),
      ),
      fetchAll(() => {
        const query = ctx.supabase
          .from('quotations')
          .select('stage, grand_total')
          .in('stage', ['Draft', 'Pending Approval', 'Sent'])
          .order('created_at', { ascending: true })
        return ctx.scopeIds ? query.in('created_by', ctx.scopeIds) : query
      }),
      fetchAll(() => {
        const query = ctx.supabase.from('leads').select('stage').order('created_at', { ascending: true })
        return ctx.scopeIds ? query.in('assigned_to', ctx.scopeIds) : query
      }),
      ctx.profile.role === 'salesperson'
        ? Promise.resolve({ rows: [] as Row[], truncated: false, error: null })
        : fetchAll(() => ctx.supabase.from('products').select('stock, reorder_level').order('id')),
    ])

    const sumBetween = (from: string, toExclusive: string) => {
      const lower = istDayStart(from)
      const upper = istDayStart(toExclusive)
      let revenue = 0
      let count = 0
      for (const inv of invoices.rows) {
        const at = new Date(inv.invoice_date).toISOString()
        if (at >= lower && at < upper) {
          revenue += inv.grand_total ?? 0
          count += 1
        }
      }
      return { revenue: round(revenue), invoices: count }
    }

    const tomorrow = addDays(today, 1)
    const byStage = (rows: Row[]) =>
      rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.stage] = (acc[row.stage] ?? 0) + 1
        return acc
      }, {})

    return {
      today,
      scope:
        ctx.profile.role === 'admin'
          ? 'whole company'
          : ctx.profile.role === 'manager'
            ? 'you and your team'
            : 'your own records',
      deliveries: deliveries.setupRequired
        ? { note: 'Delivery tracking is not set up yet (database migration 0015 pending).' }
        : {
            overdue: deliveries.counts.overdue,
            due_today: deliveries.counts.today,
            due_later_this_week: deliveries.counts.this_week,
            upcoming_after_this_week: deliveries.counts.later,
            no_date_set: deliveries.counts.unscheduled,
            delivered_this_month: deliveries.counts.deliveredThisMonth,
            most_urgent: deliveries.open.slice(0, 8).map((row) => shapeDelivery(row, today)),
          },
      sales: {
        this_month: sumBetween(monthStart, tomorrow),
        last_month: sumBetween(lastMonthStart, monthStart),
        financial_year_to_date: { from: fyStart, ...sumBetween(fyStart, tomorrow) },
      },
      outstanding_payments: {
        invoices: unpaid.rows.length,
        pending: unpaid.rows.filter((inv) => inv.payment_status === 'Pending').length,
        partially_paid: unpaid.rows.filter((inv) => inv.payment_status === 'Partially Paid').length,
        amount: round(unpaid.rows.reduce((sum, inv) => sum + (inv.grand_total ?? 0), 0)),
        note: 'Invoices not fully paid. For partly paid invoices the amount already received is not recorded, so this is the full invoice value.',
      },
      open_quotations: {
        by_stage: byStage(quotations.rows),
        total_value: round(quotations.rows.reduce((sum, q) => sum + (q.grand_total ?? 0), 0)),
      },
      leads_by_stage: byStage(leads.rows),
      ...(ctx.profile.role === 'salesperson'
        ? {}
        : {
            products_at_or_below_reorder_level: products.rows.filter(
              (p) => (p.stock ?? 0) <= (p.reorder_level ?? 0),
            ).length,
          }),
      warnings: [invoices.error, unpaid.error, quotations.error, leads.error, products.error, deliveries.error].filter(Boolean),
    }
  },
})

const getDeliveries = defineTool({
  name: 'get_deliveries',
  label: 'Checking deliveries',
  description:
    "Lists customer orders with their delivery status and due dates. Use for anything about deliveries: what is due today / this week / this month, what is overdue or delayed, what was delivered, when a customer's order is due. `days_until_due` is negative when an order is late. Combine `due_from`/`due_to` for a period (for 'this week' pass Monday to Sunday).",
  schema: z
    .object({
      show: z
        .enum(['open', 'overdue', 'delivered', 'all'])
        .optional()
        .describe(
          "open = not yet delivered (default); overdue = not delivered and past the due date; delivered = completed; all = everything.",
        ),
      due_from: dateField('Earliest expected delivery date (inclusive).').optional(),
      due_to: dateField('Latest expected delivery date (inclusive).').optional(),
      delivered_since: dateField("Only with show='delivered': delivered on or after this date.").optional(),
      delivery_status: z.enum(DELIVERY_STATUSES).optional().describe('Only orders in this exact stage.'),
      customer: textField('Customer name, phone or customer number to filter by.').optional(),
      limit: limitField,
    })
    .strict(),
  async run(ctx, input) {
    const today = todayIST()
    const show = input.show ?? 'open'

    let customerId: string | undefined
    let customerIds: string[] | undefined
    if (input.customer) {
      customerIds = await customerIdsByName(ctx, input.customer)
      if (customerIds.length === 0) return { today, count: 0, deliveries: [], note: `No customer matches "${input.customer}".` }
      if (customerIds.length === 1) customerId = customerIds[0]
    }

    const result = await fetchDeliveries(ctx, {
      scope: show === 'overdue' ? 'open' : show,
      dueFrom: input.due_from,
      dueTo: input.due_to,
      dueBefore: show === 'overdue' ? today : undefined,
      deliveredSince: show === 'delivered' ? input.delivered_since : undefined,
      customerId,
      limit: 500,
    })

    if (result.setupRequired) {
      return { error: 'Delivery tracking is not set up yet. An admin must run database migration 0015 first.' }
    }
    if (result.error) return { error: result.error }

    let rows = result.data
    if (customerIds && !customerId) {
      const wanted = new Set(customerIds)
      rows = rows.filter((row) => row.customer && wanted.has(row.customer.id))
    }
    if (input.delivery_status) rows = rows.filter((row) => row.delivery_status === input.delivery_status)

    const limit = input.limit ?? 20
    return {
      today,
      count: rows.length,
      total_value: round(rows.reduce((sum, row) => sum + (row.grand_total ?? 0), 0)),
      showing: Math.min(rows.length, limit),
      deliveries: rows.slice(0, limit).map((row) => shapeDelivery(row, today)),
    }
  },
})

const getSalesSummary = defineTool({
  name: 'get_sales_summary',
  label: 'Adding up sales',
  description:
    'Totals invoiced sales for a date range: revenue (invoice grand totals incl. GST), number of invoices, average invoice value and payment-status split. Optionally break the total down by day, month, salesperson, customer, product or category. Use for revenue, sales, best sellers, top customers and team performance questions.',
  schema: z
    .object({
      date_from: dateField('First invoice date to include.'),
      date_to: dateField('Last invoice date to include.'),
      group_by: z
        .enum(['none', 'day', 'month', 'salesperson', 'customer', 'product', 'category'])
        .optional()
        .describe('Breakdown dimension (default none).'),
      top: z.number().int().min(1).max(MAX_ROWS).optional().describe('How many groups to return, largest first (default 10).'),
    })
    .strict(),
  async run(ctx, input) {
    if (input.date_from > input.date_to) return { error: 'date_from must be on or before date_to.' }
    const groupBy = input.group_by ?? 'none'
    const range = dayRange(input.date_from, input.date_to)
    const needsItems = groupBy === 'product' || groupBy === 'category'

    const select = needsItems
      ? 'id, grand_total, payment_status, invoice_date, items:invoice_items(name, qty, line_total, product:products(category))'
      : 'id, grand_total, payment_status, invoice_date, customer:customers(name), salesperson:profiles!invoices_salesperson_id_fkey(name)'

    const { rows, truncated, error } = await fetchAll(() => {
      const query = ctx.supabase
        .from('invoices')
        .select(select)
        .gte('invoice_date', range.gte)
        .lt('invoice_date', range.lt)
        .order('invoice_date', { ascending: true })
      return ctx.scopeIds ? query.in('salesperson_id', ctx.scopeIds) : query
    })
    if (error) return { error }

    const revenue = rows.reduce((sum, inv) => sum + (inv.grand_total ?? 0), 0)
    const byPayment = rows.reduce<Record<string, { invoices: number; amount: number }>>((acc, inv) => {
      const key = inv.payment_status ?? 'Unknown'
      acc[key] = acc[key] ?? { invoices: 0, amount: 0 }
      acc[key].invoices += 1
      acc[key].amount = round(acc[key].amount + (inv.grand_total ?? 0))
      return acc
    }, {})

    const groups = new Map<string, { amount: number; invoices: number; units: number }>()
    const add = (key: string, amount: number, units = 0, invoices = 1) => {
      const group = groups.get(key) ?? { amount: 0, invoices: 0, units: 0 }
      group.amount += amount
      group.invoices += invoices
      group.units += units
      groups.set(key, group)
    }

    for (const inv of rows) {
      const day = toISTDate(inv.invoice_date)
      if (groupBy === 'day') add(day, inv.grand_total ?? 0)
      else if (groupBy === 'month') add(day.slice(0, 7), inv.grand_total ?? 0)
      else if (groupBy === 'salesperson') add(inv.salesperson?.name ?? 'Unassigned', inv.grand_total ?? 0)
      else if (groupBy === 'customer') add(inv.customer?.name ?? 'Unknown customer', inv.grand_total ?? 0)
      else if (needsItems) {
        for (const item of (inv.items ?? []) as Row[]) {
          const key = groupBy === 'product' ? (item.name ?? 'Unnamed item') : (item.product?.category ?? 'Uncategorised / custom')
          add(key, item.line_total ?? 0, item.qty ?? 0, 0)
        }
      }
    }

    const chronological = groupBy === 'day' || groupBy === 'month'
    const breakdown = Array.from(groups.entries())
      .sort(([keyA, a], [keyB, b]) => (chronological ? keyA.localeCompare(keyB) : b.amount - a.amount))
      .map(([key, group]) => ({
        [groupBy]: key,
        amount: round(group.amount),
        ...(needsItems ? { units_sold: group.units } : { invoices: group.invoices }),
      }))

    return {
      period: { from: input.date_from, to: input.date_to },
      revenue: round(revenue),
      invoices: rows.length,
      average_invoice_value: rows.length ? round(revenue / rows.length) : 0,
      by_payment_status: byPayment,
      ...(groupBy === 'none'
        ? {}
        : {
            breakdown: chronological ? breakdown.slice(0, 62) : breakdown.slice(0, input.top ?? 10),
            breakdown_note: needsItems
              ? 'Item amounts are line totals; freight and card charges are not included, so they can add up to slightly less than revenue.'
              : undefined,
          }),
      ...(truncated ? { warning: `Only the first ${MAX_SCAN_ROWS} invoices were counted. Narrow the date range.` } : {}),
    }
  },
})

const searchInvoices = defineTool({
  name: 'search_invoices',
  label: 'Looking up invoices',
  description:
    'Finds invoices (confirmed orders) by number, customer, payment status or date. Returns amount, payment status, delivery status and items. Use for pending payments, a specific invoice, or what a customer ordered.',
  schema: z
    .object({
      invoice_no: textField('Full or partial invoice number, e.g. "JB/2026/1042" or "1042".').optional(),
      customer: textField('Customer name, phone or customer number.').optional(),
      payment_status: z.enum(PAYMENT_STATUSES).optional(),
      unpaid_only: z.boolean().optional().describe('true = only invoices that are Pending or Partially Paid.'),
      date_from: dateField('Earliest invoice date.').optional(),
      date_to: dateField('Latest invoice date.').optional(),
      sort: z.enum(['newest', 'oldest', 'largest']).optional().describe('Default newest.'),
      limit: limitField,
    })
    .strict(),
  async run(ctx, input) {
    const limit = input.limit ?? 20
    const range = dayRange(input.date_from, input.date_to)

    let query = ctx.supabase
      .from('invoices')
      .select(
        '*, customer:customers(name, phone, city), salesperson:profiles!invoices_salesperson_id_fkey(name), items:invoice_items(name, qty)',
        { count: 'exact' },
      )
      .limit(limit)

    if (ctx.scopeIds) query = query.in('salesperson_id', ctx.scopeIds)
    if (input.invoice_no) query = query.ilike('invoice_no', likePattern(input.invoice_no))
    if (input.payment_status) query = query.eq('payment_status', input.payment_status)
    if (input.unpaid_only) query = query.neq('payment_status', 'Paid')
    if (range.gte) query = query.gte('invoice_date', range.gte)
    if (range.lt) query = query.lt('invoice_date', range.lt)
    if (input.customer) {
      const ids = await customerIdsByName(ctx, input.customer)
      if (ids.length === 0) return { count: 0, invoices: [], note: `No customer matches "${input.customer}".` }
      query = query.in('customer_id', ids)
    }

    query =
      input.sort === 'largest'
        ? query.order('grand_total', { ascending: false })
        : query.order('invoice_date', { ascending: input.sort === 'oldest' })

    const { data, count, error } = await query
    if (error) return { error: error.message }

    const today = todayIST()
    return {
      count: count ?? data?.length ?? 0,
      showing: data?.length ?? 0,
      invoices: ((data ?? []) as Row[]).map((inv) => ({
        invoice_no: inv.invoice_no,
        date: toISTDate(inv.invoice_date),
        customer: inv.customer?.name ?? null,
        customer_phone: inv.customer?.phone ?? null,
        city: inv.customer?.city ?? null,
        amount: inv.grand_total ?? 0,
        payment_status: inv.payment_status,
        payment_method: inv.payment_method ?? inv.payment_mode ?? null,
        delivery_status: inv.delivery_status ?? null,
        expected_delivery_date: inv.expected_delivery_date ?? null,
        days_until_due:
          inv.delivery_status && inv.delivery_status !== 'Delivered' && inv.expected_delivery_date
            ? daysUntilDue(inv.expected_delivery_date, today)
            : null,
        items: ((inv.items ?? []) as Row[]).map((item) => `${item.qty ?? 1} x ${item.name ?? 'Item'}`),
        salesperson: inv.salesperson?.name ?? null,
        invoice_id: inv.id,
        link: `/invoices/${inv.id}`,
      })),
    }
  },
})

const searchQuotations = defineTool({
  name: 'search_quotations',
  label: 'Looking up quotations',
  description:
    'Finds quotations by number, stage, customer / lead name or date. Stages: Draft, Pending Approval, Sent, Converted (became an invoice), Rejected. Use for open quotes, quotes awaiting approval, quotes needing follow-up, and past quotations for a customer.',
  schema: z
    .object({
      quote_no: textField('Full or partial quotation number, e.g. "57/26-27".').optional(),
      stage: z.enum(QUOTATION_STAGES).optional(),
      open_only: z.boolean().optional().describe('true = Draft, Pending Approval or Sent (not yet converted or rejected).'),
      party: textField('Customer or lead name to filter by.').optional(),
      date_from: dateField('Earliest creation date.').optional(),
      date_to: dateField('Latest creation date.').optional(),
      limit: limitField,
    })
    .strict(),
  async run(ctx, input) {
    const limit = input.limit ?? 20
    const range = dayRange(input.date_from, input.date_to)

    let query = ctx.supabase
      .from('quotations')
      .select(
        '*, lead:leads(name, phone), customer:customers(name, phone), creator:profiles!quotations_created_by_fkey(name), items:quotation_items(name, qty)',
        { count: 'exact' },
      )
      .order('created_at', { ascending: false })
      .limit(limit)

    if (ctx.scopeIds) query = query.in('created_by', ctx.scopeIds)
    if (input.quote_no) query = query.ilike('quote_no', likePattern(input.quote_no))
    if (input.stage) query = query.eq('stage', input.stage)
    if (input.open_only) query = query.in('stage', ['Draft', 'Pending Approval', 'Sent'])
    if (range.gte) query = query.gte('created_at', range.gte)
    if (range.lt) query = query.lt('created_at', range.lt)

    if (input.party) {
      const pattern = likePattern(input.party)
      const [customers, leads] = await Promise.all([
        ctx.supabase.from('customers').select('id').ilike('name', pattern).limit(50),
        ctx.supabase.from('leads').select('id').ilike('name', pattern).limit(50),
      ])
      const customerIds = ((customers.data ?? []) as Row[]).map((row) => row.id)
      const leadIds = ((leads.data ?? []) as Row[]).map((row) => row.id)
      if (customerIds.length === 0 && leadIds.length === 0) {
        return { count: 0, quotations: [], note: `No customer or lead matches "${input.party}".` }
      }
      // ids are UUIDs from our own queries, so they are safe inside the or() filter
      const clauses = [
        customerIds.length ? `customer_id.in.(${customerIds.join(',')})` : null,
        leadIds.length ? `lead_id.in.(${leadIds.join(',')})` : null,
      ].filter(Boolean)
      query = query.or(clauses.join(','))
    }

    const { data, count, error } = await query
    if (error) return { error: error.message }

    const today = todayIST()
    return {
      count: count ?? data?.length ?? 0,
      showing: data?.length ?? 0,
      quotations: ((data ?? []) as Row[]).map((q) => ({
        quote_no: quotationLabel(q as { id: string }),
        title: q.title ?? null,
        stage: q.stage,
        party: q.customer?.name ?? q.lead?.name ?? null,
        phone: q.customer?.phone ?? q.lead?.phone ?? null,
        amount: q.grand_total ?? 0,
        created_on: toISTDate(q.created_at),
        days_since_last_update: daysBetween(toISTDate(q.updated_at ?? q.created_at), today),
        items: ((q.items ?? []) as Row[]).map((item) => `${item.qty ?? 1} x ${item.name ?? 'Item'}`),
        created_by: q.creator?.name ?? null,
        quotation_id: q.id,
        link: `/quotations/${q.id}`,
      })),
    }
  },
})

const searchCustomers = defineTool({
  name: 'search_customers',
  label: 'Looking up customers',
  description:
    'Finds customers by name, phone, city or customer number, or lists top customers by lifetime spend. For one customer it also returns their recent orders with delivery status.',
  schema: z
    .object({
      query: textField('Name, phone, city or customer number.').optional(),
      sort: z.enum(['top_spenders', 'newest', 'name']).optional().describe('Default: top_spenders.'),
      limit: limitField,
    })
    .strict(),
  async run(ctx, input) {
    const limit = input.limit ?? 10
    let query = ctx.supabase
      .from('customers')
      .select('id, customer_number, name, phone, city, state, total_spent, created_at', { count: 'exact' })
      .limit(limit)

    if (input.query) {
      const pattern = likePattern(input.query)
      query = query.or(
        `name.ilike.${pattern},phone.ilike.${pattern},city.ilike.${pattern},customer_number.ilike.${pattern}`,
      )
    }
    query =
      input.sort === 'newest'
        ? query.order('created_at', { ascending: false })
        : input.sort === 'name'
          ? query.order('name', { ascending: true })
          : query.order('total_spent', { ascending: false })

    const { data, count, error } = await query
    if (error) return { error: error.message }
    const customers = (data ?? []) as Row[]

    // A narrow match is usually "tell me about this customer" — include their orders.
    const orders = new Map<string, Row[]>()
    if (customers.length > 0 && customers.length <= 3) {
      let invoiceQuery = ctx.supabase
        .from('invoices')
        .select('*, items:invoice_items(name, qty)')
        .in('customer_id', customers.map((c) => c.id))
        .order('invoice_date', { ascending: false })
        .limit(30)
      if (ctx.scopeIds) invoiceQuery = invoiceQuery.in('salesperson_id', ctx.scopeIds)
      const { data: invoices } = await invoiceQuery
      for (const inv of (invoices ?? []) as Row[]) {
        orders.set(inv.customer_id, [...(orders.get(inv.customer_id) ?? []), inv])
      }
    }

    return {
      count: count ?? customers.length,
      showing: customers.length,
      customers: customers.map((c) => ({
        customer_number: c.customer_number,
        name: c.name,
        phone: c.phone,
        city: c.city,
        lifetime_spend: c.total_spent ?? 0,
        customer_since: toISTDate(c.created_at),
        customer_id: c.id,
        link: `/customers/${c.id}`,
        ...(orders.has(c.id)
          ? {
              recent_orders: (orders.get(c.id) ?? []).slice(0, 10).map((inv) => ({
                invoice_no: inv.invoice_no,
                date: toISTDate(inv.invoice_date),
                amount: inv.grand_total ?? 0,
                payment_status: inv.payment_status,
                delivery_status: inv.delivery_status ?? null,
                expected_delivery_date: inv.expected_delivery_date ?? null,
                items: ((inv.items ?? []) as Row[]).map((item) => `${item.qty ?? 1} x ${item.name ?? 'Item'}`),
              })),
            }
          : {}),
      })),
    }
  },
})

const searchLeads = defineTool({
  name: 'search_leads',
  label: 'Looking up leads',
  description:
    'Finds sales leads (enquiries) by name / phone, pipeline stage, source or creation date, with a count per stage for the same filters. Stages: New, Contacted, Qualified, Quotation Sent, Negotiation, Won, Lost.',
  schema: z
    .object({
      query: textField('Lead name or phone.').optional(),
      stage: z.enum(LEAD_STAGES).optional(),
      active_only: z.boolean().optional().describe('true = exclude Won and Lost.'),
      mine_only: z.boolean().optional().describe('true = only leads assigned to the person asking ("my leads").'),
      source: textField('Lead source, e.g. Walk-in, Referral, WhatsApp.').optional(),
      created_from: dateField('Earliest creation date.').optional(),
      created_to: dateField('Latest creation date.').optional(),
      limit: limitField,
    })
    .strict(),
  async run(ctx, input) {
    const limit = input.limit ?? 20
    const range = dayRange(input.created_from, input.created_to)

    const build = (select: string) => {
      // Everyone on the staff can see every lead.
      let query: any = ctx.supabase.from('leads').select(select).order('created_at', { ascending: false })
      if (input.mine_only) query = query.eq('assigned_to', ctx.userId)
      if (input.query) {
        const pattern = likePattern(input.query)
        query = query.or(`name.ilike.${pattern},phone.ilike.${pattern}`)
      }
      if (input.stage) query = query.eq('stage', input.stage)
      if (input.active_only) query = query.not('stage', 'in', '("Won","Lost")')
      if (input.source) query = query.ilike('source', likePattern(input.source))
      if (range.gte) query = query.gte('created_at', range.gte)
      if (range.lt) query = query.lt('created_at', range.lt)
      return query
    }

    const [list, stages] = await Promise.all([
      build(
        'id, name, phone, city, stage, source, estimated_value, interested_categories, created_at, updated_at, assigned_to, assignee:profiles!leads_assigned_to_fkey(name)',
      ).limit(limit),
      fetchAll(() => build('stage, estimated_value')),
    ])
    if (list.error) return { error: list.error.message }

    // A colleague's profile is not readable, so their name comes from the staff directory.
    const listed = (list.data ?? []) as Row[]
    const staffNames = listed.some((lead) => lead.assigned_to && !lead.assignee)
      ? new Map((await getStaffDirectory(ctx.supabase)).map((person) => [person.id, person.name]))
      : new Map<string, string | null>()

    const byStage = stages.rows.reduce<Record<string, { leads: number; estimated_value: number }>>((acc, lead) => {
      acc[lead.stage] = acc[lead.stage] ?? { leads: 0, estimated_value: 0 }
      acc[lead.stage].leads += 1
      acc[lead.stage].estimated_value = round(acc[lead.stage].estimated_value + (lead.estimated_value ?? 0))
      return acc
    }, {})

    return {
      count: stages.rows.length,
      by_stage: byStage,
      showing: list.data?.length ?? 0,
      leads: ((list.data ?? []) as Row[]).map((lead) => ({
        name: lead.name,
        phone: lead.phone,
        city: lead.city,
        stage: lead.stage,
        source: lead.source,
        estimated_value: lead.estimated_value,
        interested_in: lead.interested_categories ?? [],
        created_on: toISTDate(lead.created_at),
        last_updated_on: toISTDate(lead.updated_at ?? lead.created_at),
        assigned_to: lead.assignee?.name ?? staffNames.get(lead.assigned_to) ?? (lead.assigned_to ? 'a colleague' : null),
        can_change: canChangeLead(ctx, lead.assigned_to),
        lead_id: lead.id,
        link: `/leads/${lead.id}`,
      })),
    }
  },
})

const searchProducts = defineTool({
  name: 'search_products',
  label: 'Checking inventory',
  description:
    'Finds products by name, SKU or category with price and stock on hand; can list low-stock items or best sellers. Use for stock availability, prices, and reorder questions.',
  schema: z
    .object({
      query: textField('Product name or SKU.').optional(),
      category: textField('Category, e.g. Office, Living Room, Bedroom.').optional(),
      low_stock_only: z.boolean().optional().describe('true = only products at or below their reorder level.'),
      sort: z.enum(['best_selling', 'lowest_stock', 'name', 'price_high', 'price_low']).optional().describe('Default: best_selling.'),
      limit: limitField,
    })
    .strict(),
  async run(ctx, input) {
    const limit = input.limit ?? 20
    // Cost and margin are confidential to salespersons — never select them for that role.
    const canSeeCost = ctx.profile.role !== 'salesperson'
    const columns = `id, sku, name, category, subcategory, family, price, stock, reorder_level, sold_count${canSeeCost ? ', cost, margin_pct' : ''}`

    let query: any = ctx.supabase.from('products').select(columns)
    if (input.query) {
      const pattern = likePattern(input.query)
      query = query.or(`name.ilike.${pattern},sku.ilike.${pattern}`)
    }
    if (input.category) query = query.ilike('category', likePattern(input.category))

    const sort = input.low_stock_only && !input.sort ? 'lowest_stock' : (input.sort ?? 'best_selling')
    query =
      sort === 'lowest_stock'
        ? query.order('stock', { ascending: true })
        : sort === 'name'
          ? query.order('name', { ascending: true })
          : sort === 'price_high'
            ? query.order('price', { ascending: false })
            : sort === 'price_low'
              ? query.order('price', { ascending: true })
              : query.order('sold_count', { ascending: false })

    // "stock <= reorder_level" compares two columns, which PostgREST cannot filter on,
    // so read a wider page and filter here.
    const { data, error } = await query.limit(input.low_stock_only ? 1000 : limit)
    if (error) return { error: error.message }

    let products = (data ?? []) as Row[]
    if (input.low_stock_only) products = products.filter((p) => (p.stock ?? 0) <= (p.reorder_level ?? 0))

    return {
      count: products.length,
      showing: Math.min(products.length, limit),
      products: products.slice(0, limit).map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        subcategory: p.subcategory,
        material: p.family,
        price: p.price,
        stock: p.stock,
        reorder_level: p.reorder_level,
        stock_state: (p.stock ?? 0) <= 0 ? 'out of stock' : (p.stock ?? 0) <= (p.reorder_level ?? 0) ? 'low' : 'ok',
        units_sold: p.sold_count,
        ...(canSeeCost ? { cost: p.cost, margin_pct: p.margin_pct } : {}),
        gst_pct: p.gst_pct,
        product_id: p.id,
        link: `/inventory/${p.id}`,
      })),
    }
  },
})

// -----------------------------------------------------------------------------
// Registry
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// Tools that change data — leads only
// -----------------------------------------------------------------------------

// Checked against the admin's lists in run(): cleanLeadDraft drops anything else.
const categoryNames = z.array(z.string().trim().max(60)).max(20).optional()
const sourceName = z.string().trim().max(60).optional()
const leadChoices = async () => {
  const lists = await getLists()
  return [lists.categories.map((category) => category.name), lists.leadSources] as const
}

/** The same rule as the lead screens: admin, the assigned person, or their manager. */
function canChangeLead(ctx: SessionContext, assignedTo: string | null | undefined): boolean {
  return canEditLead(
    {
      role: ctx.profile.role as 'admin' | 'manager' | 'salesperson',
      userId: ctx.userId,
      teamIds: ctx.profile.role === 'manager' ? (ctx.scopeIds ?? []) : [],
    },
    assignedTo,
  )
}

const createLead = defineTool({
  name: 'create_lead',
  label: 'Creating the lead',
  description:
    'Creates a new lead (enquiry) in the CRM, assigned to the person asking. Use it as soon as the user asks to add / create / save a lead or enquiry and has given a name and a phone number; do not ask for confirmation first. Fill every field the user mentioned and leave the rest out. If a lead with the same phone already exists the tool returns it instead of creating a second one.',
  schema: z
    .object({
      name: z.string().trim().min(2).max(120).describe('Customer or company name in Latin letters, without "ji", "sir", "madam".'),
      phone: z.string().trim().min(1).max(40).describe('Phone number exactly as the user gave it. Never invent or pad digits.'),
      email: z.string().trim().max(160).optional(),
      city: z.string().trim().max(80).optional(),
      state: z.string().trim().max(80).optional(),
      address: z.string().trim().max(300).optional().describe('Locality or street, if mentioned.'),
      source: sourceName.describe('One of the lead sources in "Lists of this shop". How the lead came in, only if the user said so. A person who came to the showroom is "Walk-in".'),
      interested_categories: categoryNames.describe('Categories from "Lists of this shop". Rooms the wanted furniture belongs to, e.g. a sofa is "Living Room".'),
      estimated_value: z.number().positive().max(1e9).optional().describe('Budget in rupees ("50 hazaar" = 50000, "dedh lakh" = 150000). Only if mentioned.'),
      notes: z.string().trim().max(600).optional().describe('One or two short sentences in English: the product wanted, size, colour, timeline, follow-up asked for.'),
      allow_duplicate: z.boolean().optional().describe('true only after the user has been told a lead with this phone exists and still wants a new one.'),
    })
    .strict(),
  async run(ctx, input) {
    const draft = cleanLeadDraft(input, ...(await leadChoices()))
    if (!draft.name || draft.name.length < 2) {
      return { error: 'A name is needed to create the lead. Ask the user for it.' }
    }
    if (!draft.phone) {
      return {
        error: `"${input.phone}" is not a complete phone number: it must have 10 digits (up to 15 with a country code). Nothing was created. Ask the user for the full number.`,
      }
    }

    if (!input.allow_duplicate) {
      const { data: existing } = await ctx.supabase
        .from('leads')
        .select('id, name, phone, stage, assigned_to')
        .ilike('phone', `%${draft.phone.slice(-10)}%`)
        .limit(1)
      const match = ((existing ?? []) as Row[])[0]
      if (match) {
        return {
          created: false,
          already_exists: true,
          message: 'A lead with this phone number already exists. Nothing was created.',
          lead: { name: match.name, phone: match.phone, stage: match.stage, can_change: canChangeLead(ctx, match.assigned_to), lead_id: match.id, link: `/leads/${match.id}` },
        }
      }
    }

    const { data: lead, error } = await ctx.supabase
      .from('leads')
      .insert({
        name: draft.name,
        phone: draft.phone,
        email: draft.email ?? null,
        city: draft.city ?? null,
        state: draft.state ?? null,
        address: draft.address ?? null,
        stage: 'New',
        source: draft.source ?? null,
        assigned_to: ctx.userId,
        interested_categories: draft.interested_categories ?? [],
        estimated_value: draft.estimated_value ?? null,
        demographic: {},
        notes: draft.notes ?? null,
        customer_id: null,
      })
      .select('id, name, phone')
      .single()
    if (error || !lead) return { error: `The lead could not be saved: ${error?.message ?? 'unknown error'}` }

    await ctx.supabase.from('lead_activities').insert({
      lead_id: lead.id,
      type: 'created',
      text: 'Lead created (through the assistant)',
      by: ctx.userId,
    })
    revalidatePath('/leads')

    return {
      created: true,
      lead: {
        name: lead.name,
        phone: lead.phone,
        stage: 'New',
        assigned_to: 'you',
        city: draft.city ?? null,
        source: draft.source ?? null,
        interested_in: draft.interested_categories ?? [],
        estimated_value: draft.estimated_value ?? null,
        notes: draft.notes ?? null,
        lead_id: lead.id,
        link: `/leads/${lead.id}`,
        create_quotation_link: `/quotations/new?lead_id=${lead.id}`,
      },
    }
  },
})

const updateLead = defineTool({
  name: 'update_lead',
  label: 'Updating the lead',
  description:
    'Changes an existing lead: any of its details (name, phone, e-mail, address, city, state, source, interested categories, budget), its pipeline stage, and / or adds a note to its history (a call summary, a follow-up, what the customer said). Give only what changes. Needs the lead_id from search_leads or create_lead — search first if you do not have it. Only works on leads the user may change (can_change).',
  schema: z
    .object({
      lead_id: z.string().uuid().describe('lead_id from a search_leads or create_lead result.'),
      stage: z.enum(LEAD_STAGES).optional().describe('New stage, only if the user asked to move it.'),
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().min(1).max(40).optional().describe('New phone number exactly as given.'),
      email: z.string().trim().max(160).optional(),
      address: z.string().trim().max(300).optional(),
      city: z.string().trim().max(80).optional(),
      state: z.string().trim().max(80).optional(),
      source: sourceName.describe('One of the lead sources in "Lists of this shop".'),
      interested_categories: categoryNames.describe('The full new list, from the categories in "Lists of this shop".'),
      estimated_value: z.number().positive().max(1e9).optional().describe('Budget in rupees.'),
      note: z.string().trim().min(1).max(1000).optional().describe('Note to add to the lead history. Keep the user\'s own wording and language; do not translate it.'),
    })
    .strict(),
  async run(ctx, input) {
    const { lead_id: _leadId, stage: _stage, note: _note, ...detailInput } = input
    const details: Row = {}
    if (Object.values(detailInput).some((value) => value !== undefined)) {
      const clean = cleanLeadDraft(detailInput, ...(await leadChoices()))
      if (detailInput.phone !== undefined && !clean.phone) {
        return { error: `"${detailInput.phone}" is not a complete phone number (10 digits needed). Nothing was changed.` }
      }
      if (detailInput.email !== undefined && detailInput.email !== '' && !clean.email) {
        return { error: `"${detailInput.email}" is not a valid e-mail address. Nothing was changed.` }
      }
      Object.assign(details, clean)
    }
    if (!input.stage && !input.note && Object.keys(details).length === 0) {
      return { error: 'Nothing to change was given.' }
    }

    const { data: lead } = await ctx.supabase
      .from('leads')
      .select('id, name, stage, assigned_to')
      .eq('id', input.lead_id)
      .maybeSingle()
    if (!lead) return { error: 'Lead not found.' }
    if (!canChangeLead(ctx, lead.assigned_to)) return { error: LEAD_VIEW_ONLY_MESSAGE }

    const done: string[] = []
    if (Object.keys(details).length > 0) {
      const { error } = await ctx.supabase.from('leads').update(details).eq('id', lead.id)
      if (error) return { error: `The lead could not be changed: ${error.message}` }
      done.push(...Object.entries(details).map(([key, value]) => `${key.replace(/_/g, ' ')} → ${Array.isArray(value) ? value.join(', ') : value}`))
    }
    if (input.stage && input.stage !== lead.stage) {
      const { error } = await ctx.supabase.from('leads').update({ stage: input.stage }).eq('id', lead.id)
      if (error) return { error: `The stage could not be changed: ${error.message}` }
      await ctx.supabase.from('lead_activities').insert({
        lead_id: lead.id,
        type: 'stage',
        text: `Stage changed from ${lead.stage} to ${input.stage}`,
        by: ctx.userId,
      })
      done.push(`stage ${lead.stage} → ${input.stage}`)
    }
    if (input.note) {
      const { error } = await ctx.supabase.from('lead_activities').insert({
        lead_id: lead.id,
        type: 'note',
        text: input.note,
        by: ctx.userId,
      })
      if (error) return { error: `The note could not be saved: ${error.message}`, done }
      done.push('note added')
    }
    revalidatePath('/leads')
    revalidatePath(`/leads/${lead.id}`)

    return {
      updated: done.length > 0,
      done: done.length > 0 ? done : [`already in stage ${lead.stage}; nothing to change`],
      lead: { name: details.name ?? lead.name, stage: input.stage ?? lead.stage, lead_id: lead.id, link: `/leads/${lead.id}` },
    }
  },
})

const TOOLS = [
  createLead,
  updateLead,
  ...WRITE_TOOLS,
  ...HR_TOOLS,
  ...SETUP_TOOLS,
  getBusinessOverview,
  getDeliveries,
  getSalesSummary,
  searchInvoices,
  searchQuotations,
  searchCustomers,
  searchLeads,
  searchProducts,
] as const

const TOOLS_BY_NAME = new Map<string, AssistantTool<z.ZodType>>(
  TOOLS.map((tool) => [tool.name, tool as unknown as AssistantTool<z.ZodType>]),
)

/** The tabs a tool belongs to: a person may use it when they have any of them. */
const TOOL_TABS: Record<(typeof TOOLS)[number]['name'], readonly TabKey[] | 'admin'> = {
  create_lead: ['leads'],
  update_lead: ['leads'],
  search_leads: ['leads', 'quotations'],
  create_customer: ['customers', 'quotations'],
  update_customer: ['customers'],
  search_customers: ['customers', 'quotations', 'invoices'],
  get_quotation: ['quotations'],
  create_quotation: ['quotations', 'scan'],
  update_quotation: ['quotations'],
  quotation_action: ['quotations'],
  search_quotations: ['quotations'],
  update_invoice: ['invoices', 'deliveries'],
  search_invoices: ['invoices'],
  send_on_whatsapp: ['quotations', 'invoices'],
  create_product: ['inventory'],
  update_product: ['inventory'],
  search_products: ['inventory', 'catalog', 'scan', 'quotations'],
  get_deliveries: ['deliveries'],
  get_sales_summary: ['dashboard', 'analytics', 'invoices'],
  get_business_overview: ['dashboard'],
  get_my_hr: ['hr'],
  get_team_hr: ['hr'],
  apply_leave: ['hr'],
  cancel_leave: ['hr'],
  review_leave: ['hr'],
  set_leave_balance: ['hr'],
  mark_attendance: ['hr'],
  search_orders: ['orders'],
  create_order: ['orders'],
  get_order: ['orders'],
  update_order: ['orders'],
  change_list: 'admin',
}

function mayUse(access: Access, name: string): boolean {
  const tabs = TOOL_TABS[name as keyof typeof TOOL_TABS]
  if (!tabs) return false
  return tabs === 'admin' ? access.role === 'admin' : canOpenAny(access, tabs)
}

/** Tool definitions (name, description, JSON Schema for the arguments). */
const DEFINITIONS: AssistantToolDefinition[] = TOOLS.map((tool) => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(tool.schema, { io: 'input' }) as Record<string, unknown>
  return { name: tool.name, description: tool.description, parameters: schema }
})

/** Only the tools of the tabs this person has. */
export function assistantTools(access: Access): AssistantToolDefinition[] {
  return DEFINITIONS.filter((tool) => mayUse(access, tool.name))
}

export function toolLabel(name: string): string {
  return TOOLS_BY_NAME.get(name)?.label ?? 'Checking the CRM'
}

export type { ToolOutcome }

/** Validates the model's input, runs the tool, and never throws. */
export async function runAssistantTool(
  ctx: SessionContext,
  name: string,
  rawInput: unknown,
): Promise<ToolOutcome> {
  const tool = TOOLS_BY_NAME.get(name)
  if (!tool) return { content: JSON.stringify({ error: `Unknown tool "${name}".` }), isError: true }

  const current = await getCurrentAccess()
  if (!current || !mayUse(current.access, name)) return { content: JSON.stringify({ error: NO_TAB_ACCESS }), isError: true }

  const parsed = tool.schema.safeParse(rawInput ?? {})
  if (!parsed.success) {
    return {
      content: JSON.stringify({
        error:
          'Invalid tool input — nothing was done. If an id was wrong, search for the record to get its id, then call this tool again before replying to the user.',
        issues: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`),
      }),
      isError: true,
    }
  }

  try {
    const result = await tool.run(ctx, parsed.data)
    const isError = typeof result === 'object' && result !== null && 'error' in result
    return { content: JSON.stringify(result), isError }
  } catch (error) {
    console.error(`[assistant] tool ${name} failed`, error)
    return { content: JSON.stringify({ error: 'The lookup failed. Try again or narrow the question.' }), isError: true }
  }
}
