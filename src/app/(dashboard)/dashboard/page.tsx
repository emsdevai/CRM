import Link from 'next/link'
import { SafeImage as Image } from '@/components/shared/safe-image'
import { TrendingUp, Target, BarChart3, ArrowUpRight, ArrowRight, Package, Plus, ScanLine, UserPlus } from 'lucide-react'
import {
  getDashboardKPIs,
  getRecentLeads,
  getRecentInvoices,
  getBestSellers,
  getSalesTrend,
  getRevenueByCategory,
  getCurrentProfile,
} from '@/lib/actions/dashboard'
import { getPendingApprovalsCount } from '@/lib/actions/analytics'
import { getDeliverySummary } from '@/lib/actions/deliveries'
import { ExportButton } from '@/components/export/export-button'
import { OrderAlertsCard } from '@/components/orders/order-alerts'
import { DeliveriesWidget } from '@/components/deliveries/deliveries-widget'
import { AskBar } from '@/components/dashboard/ask-bar'
import { Spotlight } from '@/components/dashboard/spotlight'
import { getGreeting, longToday } from '@/components/dashboard/greeting'
import { OrdersView } from '@/components/dashboard/orders-view'
import { KpiTile } from '@/components/dashboard/kpi-tile'
import { MonthRing } from '@/components/dashboard/month-ring'
import { Pipeline } from '@/components/dashboard/pipeline'
import { RevenuePanel } from '@/components/dashboard/revenue-panel'
import { CategoryDonut } from '@/components/dashboard/category-donut'
import { ActivityTabs } from '@/components/dashboard/activity-tabs'
import { canOpen } from '@/lib/access'
import { getCurrentAccess } from '@/lib/server/access'
import { cn, formatCurrency } from '@/lib/utils'
import type { Product } from '@/lib/types/database'
import { BUSINESS_TIME_ZONE, addDays, todayIST } from '@/lib/utils/dates'

// ---------------------------------------------------------------------------
// Category fill colours matching FURNITURE_CATEGORIES
// ---------------------------------------------------------------------------
const CATEGORY_COLORS: Record<string, string> = {
  'Living Room': '#ad5a22', // rust
  Bedroom:       '#0f766e', // lake teal
  Dining:        '#d1a437', // brass
  Office:        '#4b5d8a', // slate blue
  Outdoor:       '#7c9a5c', // sage
  Storage:       '#7c3a5c', // plum
  Decor:         '#c8746a', // clay rose
  Uncategorized: '#a3978a',
}
// Categories without a colour of their own take the next one from this list.
const CATEGORY_PALETTE = ['#ad5a22', '#0f766e', '#d1a437', '#4b5d8a', '#7c3a5c', '#7c9a5c', '#c8746a', '#5a2d14']

// ---------------------------------------------------------------------------
// Best sellers: a ranked board, each bar as long as its share of the top seller
// ---------------------------------------------------------------------------
function BestSellers({ products }: { products: Product[] }) {
  const top = Math.max(...products.map((p) => p.sold_count ?? 0), 1)

  return (
    <section className="reveal rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6" aria-labelledby="best-sellers-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="best-sellers-title" className="text-base font-semibold tracking-tight text-zinc-900">
          Best sellers
        </h2>
        <Link href="/inventory" className="group flex items-center gap-1 text-sm font-medium text-blue-700 hover:text-blue-800">
          Inventory
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>

      {products.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-400">No products yet</p>
      ) : (
        <ol className="mt-4 grid gap-x-8 gap-y-1 lg:grid-cols-2">
          {products.map((product, index) => {
            const sold = product.sold_count ?? 0
            const low = product.stock <= product.reorder_level
            return (
              <li
                key={product.id}
                className="group flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-zinc-50"
              >
                <span className="w-6 flex-none text-center font-display text-lg font-semibold tabular-nums text-zinc-300 transition-colors group-hover:text-blue-700">
                  {index + 1}
                </span>
                <div className="flex h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-xl border border-zinc-100 bg-zinc-100 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3">
                  {product.image_url ? (
                    <Image src={product.image_url} alt="" width={48} height={48} className="h-full w-full object-cover" />
                  ) : (
                    <Package className="h-5 w-5 text-zinc-300" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-sm font-medium text-zinc-900">{product.name}</p>
                    <p className="flex-none text-sm tabular-nums text-zinc-500">
                      <span className="font-display font-semibold text-zinc-900">{sold}</span> sold
                    </p>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <div
                      className="grow-x h-full rounded-full bg-gradient-to-r from-gold-300 to-blue-600"
                      style={{ width: sold > 0 ? `${Math.max(4, (sold / top) * 100)}%` : 0, '--d': `${0.1 + index * 0.08}s` } as React.CSSProperties}
                    />
                  </div>
                  <p className="mt-1.5 truncate text-xs text-zinc-500">
                    {formatCurrency(product.price)}
                    {product.category ? `, ${product.category}` : ''}
                    <span className={product.stock <= 0 ? 'text-red-600' : low ? 'text-amber-600' : undefined}>
                      {product.stock <= 0 ? ', out of stock' : `, ${product.stock} in stock`}
                    </span>
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const [{ view }, current] = await Promise.all([searchParams, getCurrentAccess()])
  // Orders has a view of its own for people who can open Orders.
  if (!current || !canOpen(current.access, 'orders')) return <SalesView />
  const orders = view === 'orders'
  return (
    <div className="space-y-4">
      <nav aria-label="Dashboard view" className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 text-sm font-medium">
        {([['Sales', '/dashboard', !orders], ['Orders', '/dashboard?view=orders', orders]] as const).map(([label, href, on]) => (
          <Link key={label} href={href} aria-current={on ? 'page' : undefined} className={cn('rounded-lg px-5 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700', on ? 'bg-blue-700 text-white' : 'text-zinc-600 hover:bg-zinc-50')}>
            {label}
          </Link>
        ))}
      </nav>
      {orders ? <OrdersView name={current.profile.name} canCreate={current.access.ordersCreate} /> : <SalesView />}
    </div>
  )
}

async function SalesView() {
  // Fetch all data in parallel
  const [
    profileResult,
    kpiResult,
    salesTrendResult,
    categoryResult,
    recentLeadsResult,
    recentInvoicesResult,
    bestSellersResult,
    pendingApprovalsResult,
    deliverySummary,
  ] = await Promise.all([
    getCurrentProfile(),
    getDashboardKPIs(),
    getSalesTrend(),
    getRevenueByCategory(),
    getRecentLeads(),
    getRecentInvoices(),
    getBestSellers(),
    getPendingApprovalsCount(),
    getDeliverySummary(),
  ])

  const profile = profileResult.data
  const kpis = kpiResult.data
  const salesTrend = salesTrendResult.data
  const categoryRevenue = categoryResult.data
  const recentLeads = recentLeadsResult.data
  const recentInvoices = recentInvoicesResult.data
  const bestSellers = bestSellersResult.data
  const pendingCount = pendingApprovalsResult.data

  const pieData = categoryRevenue.map((c, index) => ({
    category: c.category,
    revenue: c.revenue,
    fill: CATEGORY_COLORS[c.category] ?? CATEGORY_PALETTE[index % CATEGORY_PALETTE.length],
  }))

  // The last 30 days of collected revenue, a figure for every day, for the small line on the revenue tile.
  const today = todayIST()
  const revenueByDay = new Map(salesTrend.map((d) => [d.date, d.revenue]))
  const daily = Array.from({ length: 30 }, (_, index) => revenueByDay.get(addDays(today, index - 29)) ?? 0)
  // Each point is the week up to that day: single days are too jumpy to read as a trend.
  const revenueSpark = daily.map((_, index) => daily.slice(Math.max(0, index - 6), index + 1).reduce((sum, v) => sum + v, 0))

  const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: BUSINESS_TIME_ZONE }).format(new Date())

  const todayStr = longToday()

  const showApprovalsBanner =
    pendingCount > 0 && profile?.role !== 'salesperson'

  // The opening panel says, in a sentence, what needs attention today.
  const activeLeads = kpis?.active_leads ?? 0
  const counts = deliverySummary && !deliverySummary.setupRequired && !deliverySummary.error ? deliverySummary.counts : null
  const dueSoon = counts ? counts.today + counts.this_week : 0
  const overdue = counts?.overdue ?? 0
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const briefing: { text: string; href: string; urgent?: boolean }[] = [
    { text: plural(activeLeads, 'lead in play', 'leads in play'), href: '/leads' },
  ]
  if (showApprovalsBanner) {
    briefing.push({
      text: plural(pendingCount, 'quotation waiting for your approval', 'quotations waiting for your approval'),
      href: '/quotations?stage=Pending+Approval',
    })
  }
  if (overdue > 0) {
    briefing.push({ text: plural(overdue, 'delivery running late', 'deliveries running late'), href: '/deliveries', urgent: true })
  } else if (counts) {
    briefing.push({
      text: dueSoon > 0 ? plural(dueSoon, 'delivery due this week', 'deliveries due this week') : 'no deliveries due this week',
      href: '/deliveries',
    })
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Opening row: who, when, what needs attention, and the month so far */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-3">
        <Spotlight
          color="rgb(240 217 140 / 0.16)"
          size="30rem"
          className="walnut settle-in overflow-hidden rounded-3xl px-5 py-6 shadow-[var(--shadow-float)] sm:px-8 sm:py-8 xl:col-span-2"
        >
          <div className="aurora-a" aria-hidden="true" />
          <div className="aurora-b" aria-hidden="true" />

          <div className="relative z-10">
            <p className="text-sm font-medium text-orange-50/60">{todayStr}</p>
            <h1 className="mt-1.5 text-3xl font-semibold leading-[1.05] tracking-tight text-white sm:text-[2.75rem]">
              {getGreeting(profile?.name ?? null)}
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-orange-50/75 sm:text-lg">
              {briefing.map((item, index) => (
                <span key={item.href + index}>
                  {index > 0 && (index === briefing.length - 1 ? ' and ' : ', ')}
                  <Link
                    href={item.href}
                    className={
                      item.urgent
                        ? 'font-semibold text-red-300 underline decoration-red-300/50 underline-offset-4 hover:decoration-red-300'
                        : 'font-semibold text-gold-200 underline decoration-gold-300/40 underline-offset-4 hover:decoration-gold-200'
                    }
                  >
                    {index === 0 ? item.text.charAt(0).toUpperCase() + item.text.slice(1) : item.text}
                  </Link>
                </span>
              ))}
              .
            </p>

            {/* Ask or tell the assistant, straight from here */}
            <div className="mt-6 max-w-2xl">
              <AskBar />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Link
                href="/quotations/new"
                className="btn-brass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2c160b]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New quotation
              </Link>
              <Link
                href="/leads"
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Leads
              </Link>
              <Link
                href="/scan"
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200"
              >
                <ScanLine className="h-4 w-4" aria-hidden="true" />
                Scan a product
              </Link>
              <ExportButton
                dataset="analytics"
                label="Export sales"
                className="rounded-full border-white/20 bg-white/[0.08] px-4 py-2.5 font-semibold text-white hover:bg-white/[0.16]"
              />
            </div>
          </div>
        </Spotlight>

        <MonthRing
          monthName={monthName}
          revenue={kpis?.month_revenue ?? 0}
          lastMonth={kpis?.last_month_revenue ?? 0}
          // A person's own target only measures a person's own sales.
          annualTarget={profile?.role === 'salesperson' ? (profile.annual_target ?? null) : null}
        />
      </div>

      <OrderAlertsCard place="dashboard" />

      {/* Headline figures: each counts up and opens its page */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiTile
          title="Total revenue"
          value={kpis?.total_revenue ?? 0}
          format="currency"
          change={kpis?.revenue_change_pct}
          icon={TrendingUp}
          href="/invoices"
          spark={revenueSpark}
          delay={0.12}
        />
        <KpiTile
          title="Active leads"
          value={kpis?.active_leads ?? 0}
          format="number"
          change={kpis?.leads_change_pct}
          icon={Target}
          href="/leads"
          delay={0.18}
        />
        <KpiTile
          title="Average deal"
          value={kpis?.avg_deal_size ?? 0}
          format="currency"
          note="per invoice"
          icon={BarChart3}
          href="/invoices"
          delay={0.24}
        />
        <KpiTile
          title="Conversion rate"
          value={kpis?.conversion_rate ?? 0}
          format="percent"
          note="of all leads won"
          icon={ArrowUpRight}
          href="/analytics"
          delay={0.3}
        />
      </div>

      {/* Money in, and what it came from */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RevenuePanel data={salesTrend} today={today} />
        </div>
        <CategoryDonut data={pieData} />
      </div>

      {/* Where the leads stand, and what just came in */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
        <Pipeline stages={kpis?.pipeline ?? []} />
        <ActivityTabs
          leads={recentLeads.slice(0, 6).map((lead) => ({
            id: lead.id,
            name: lead.name,
            phone: lead.phone,
            source: lead.source,
            stage: lead.stage,
            created_at: lead.created_at,
          }))}
          invoices={recentInvoices.slice(0, 6).map((invoice) => ({
            id: invoice.id,
            invoice_no: invoice.invoice_no,
            invoice_date: invoice.invoice_date,
            customer: invoice.customer?.name ?? null,
            grand_total: invoice.grand_total ?? 0,
            payment_status: invoice.payment_status,
          }))}
        />
      </div>

      {/* Deliveries: what is due and what is late */}
      {deliverySummary && (
        <div className="reveal">
          <DeliveriesWidget summary={deliverySummary} />
        </div>
      )}

      <BestSellers products={bestSellers} />
    </div>
  )
}
