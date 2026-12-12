import Link from 'next/link'
import { SafeImage as Image } from '@/components/shared/safe-image'
import {
  TrendingUp,
  Target,
  BarChart3,
  ArrowUpRight,
  ArrowRight,
  Package,
  Plus,
  ScanLine,
} from 'lucide-react'
import { StatCard } from '@/components/shared/stat-card'
import { SalesChart } from '@/components/analytics/sales-chart'
import { CategoryPie } from '@/components/analytics/category-pie'
import { StageBadge, PaymentBadge } from '@/components/shared/status-badge'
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
import { DeliveriesWidget } from '@/components/deliveries/deliveries-widget'
import { formatCurrency, formatDate, formatRelativeTime, getInitials } from '@/lib/utils'
import type { Lead, Invoice, Profile, Product } from '@/lib/types/database'
import { BUSINESS_TIME_ZONE } from '@/lib/utils/dates'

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
// Time-aware greeting
// ---------------------------------------------------------------------------
function getGreeting(name: string | null): string {
  // The server's clock is not in India: read the hour in IST, whatever the machine.
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: BUSINESS_TIME_ZONE }).format(new Date()),
  )
  const first = name?.split(' ')[0] ?? 'there'
  if (hour < 12) return `Good morning, ${first}`
  if (hour < 17) return `Good afternoon, ${first}`
  return `Good evening, ${first}`
}

// ---------------------------------------------------------------------------
// Recent Leads Table
// ---------------------------------------------------------------------------
function RecentLeadsTable({
  leads,
}: {
  leads: (Lead & { assignee: Profile | null })[]
}) {
  return (
    <div className="bg-white rounded-xl border border-zinc-200 flex flex-col">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-zinc-900">Recent Leads</h3>
        <Link
          href="/leads"
          className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
        >
          View All <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      <div className="overflow-x-auto flex-1">
        <table className="phone-cards w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-100">
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">Name</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400 hidden sm:table-cell">Source</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">Stage</th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400 hidden md:table-cell">
                Added
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-50">
            {leads.slice(0, 8).map((lead) => (
              <tr key={lead.id} className="hover:bg-zinc-50/50 transition-colors">
                <td className="px-5 py-2.5">
                  <div>
                    <Link
                      href={`/leads/${lead.id}`}
                      className="text-sm font-medium text-zinc-900 hover:text-blue-600 transition-colors"
                    >
                      {lead.name}
                    </Link>
                    <p className="text-xs text-zinc-400">{lead.phone}</p>
                  </div>
                </td>
                <td className="px-5 py-2.5 hidden sm:table-cell">
                  <span className="text-xs text-zinc-500">{lead.source ?? '—'}</span>
                </td>
                <td className="px-5 py-2.5">
                  <StageBadge stage={lead.stage} />
                </td>
                <td className="px-5 py-2.5 text-right hidden md:table-cell">
                  <span className="whitespace-nowrap text-xs text-zinc-400">
                    {formatRelativeTime(lead.created_at)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {leads.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-zinc-400">No leads yet</p>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Recent Invoices Table
// ---------------------------------------------------------------------------
function RecentInvoicesTable({
  invoices,
}: {
  invoices: (Invoice & { customer: { name: string; phone: string | null } | null })[]
}) {
  return (
    <div className="bg-white rounded-xl border border-zinc-200 flex flex-col">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-zinc-900">Recent Invoices</h3>
        <Link
          href="/invoices"
          className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
        >
          View All <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      <div className="overflow-x-auto flex-1">
        <table className="phone-cards w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-100">
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">Invoice</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400 hidden sm:table-cell">
                Customer
              </th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400">Amount</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-50">
            {invoices.slice(0, 8).map((inv) => (
              <tr key={inv.id} className="hover:bg-zinc-50/50 transition-colors">
                <td className="px-5 py-2.5">
                  <Link
                    href={`/invoices/${inv.id}`}
                    className="text-sm font-medium text-zinc-900 hover:text-blue-600 transition-colors"
                  >
                    {inv.invoice_no}
                  </Link>
                  <p className="text-xs text-zinc-400">{formatDate(inv.invoice_date)}</p>
                </td>
                <td className="px-5 py-2.5 hidden sm:table-cell">
                  <span className="text-sm text-zinc-600">{inv.customer?.name ?? '—'}</span>
                </td>
                <td className="px-5 py-2.5 text-right">
                  <span className="text-sm font-semibold text-zinc-900 tabular-nums">
                    {formatCurrency(inv.grand_total ?? 0)}
                  </span>
                </td>
                <td className="px-5 py-2.5">
                  <PaymentBadge status={inv.payment_status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {invoices.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-zinc-400">No invoices yet</p>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Best Sellers Table
// ---------------------------------------------------------------------------
function BestSellersTable({ products }: { products: Product[] }) {
  return (
    <div className="bg-white rounded-xl border border-zinc-200">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-zinc-900">Best Sellers</h3>
        <Link
          href="/inventory"
          className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
        >
          View Inventory <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="phone-cards w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-100">
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">#</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">Product</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400 hidden sm:table-cell">
                Category
              </th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400">Price</th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400">Units Sold</th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400 hidden md:table-cell">
                Stock
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-50">
            {products.map((product, idx) => (
              <tr key={product.id} className="hover:bg-zinc-50/50 transition-colors">
                <td className="px-5 py-3">
                  <span className="text-xs font-bold text-zinc-400 tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                </td>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-100 flex-shrink-0 flex items-center justify-center border border-zinc-100">
                      {product.image_url ? (
                        <Image
                          src={product.image_url}
                          alt={product.name}
                          width={36}
                          height={36}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-4 h-4 text-zinc-300" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900 leading-tight">
                        {product.name}
                      </p>
                      <p className="text-xs text-zinc-400">{product.sku}</p>
                    </div>
                  </div>
                </td>
                <td className="px-5 py-3 hidden sm:table-cell">
                  <span className="text-sm text-zinc-500">{product.category ?? '—'}</span>
                </td>
                <td className="px-5 py-3 text-right">
                  <span className="text-sm font-semibold text-zinc-900 tabular-nums">
                    {formatCurrency(product.price)}
                  </span>
                </td>
                <td className="px-5 py-3 text-right">
                  <span className="text-sm font-bold text-blue-600 tabular-nums">
                    {product.sold_count}
                  </span>
                </td>
                <td className="px-5 py-3 text-right hidden md:table-cell">
                  <span
                    className={
                      product.stock <= 0
                        ? 'text-red-600 font-medium text-sm tabular-nums'
                        : product.stock <= product.reorder_level
                          ? 'text-amber-600 font-medium text-sm tabular-nums'
                          : 'text-zinc-600 text-sm tabular-nums'
                    }
                  >
                    {product.stock}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {products.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-zinc-400">No products yet</p>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default async function DashboardPage() {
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

  // Format KPIs
  const totalRevenueFormatted = formatCurrency(kpis?.total_revenue ?? 0)
  const avgDealSizeFormatted = formatCurrency(kpis?.avg_deal_size ?? 0)

  // Prepare chart data
  const salesChartData = salesTrend.map((d) => ({
    date: d.date,
    revenue: d.revenue,
  }))

  const pieData = categoryRevenue.map((c, index) => ({
    category: c.category,
    revenue: c.revenue,
    fill: CATEGORY_COLORS[c.category] ?? CATEGORY_PALETTE[index % CATEGORY_PALETTE.length],
  }))

  // Date string
  const todayStr = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: BUSINESS_TIME_ZONE,
  }).format(new Date())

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
    <div className="space-y-5">
      {/* Opening panel: who, when, and what needs attention */}
      <section className="walnut settle-in overflow-hidden rounded-3xl px-5 py-6 shadow-[var(--shadow-float)] sm:px-8 sm:py-8">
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
        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <Link
            href="/quotations/new"
            className="btn-brass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2c160b]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New quotation
          </Link>
          <Link
            href="/scan"
            className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200"
          >
            <ScanLine className="h-4 w-4" aria-hidden="true" />
            Scan a product
          </Link>
        </div>
      </section>

      {/* KPI row */}
      <div className="settle-in-2 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title="Total Revenue"
          value={totalRevenueFormatted}
          change={kpis?.revenue_change_pct}
          icon={TrendingUp}
        />
        <StatCard
          title="Active Leads"
          value={String(kpis?.active_leads ?? 0)}
          change={kpis?.leads_change_pct}
          icon={Target}
        />
        <StatCard
          title="Avg Deal Size"
          value={avgDealSizeFormatted}
          icon={BarChart3}
        />
        <StatCard
          title="Conversion Rate"
          value={`${kpis?.conversion_rate ?? 0}%`}
          icon={ArrowUpRight}
        />
      </div>

      {/* Deliveries — what is due and what is late */}
      {deliverySummary && <DeliveriesWidget summary={deliverySummary} />}

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <SalesChart data={salesChartData} title="Sales Trend — Last 30 Days" />
        </div>
        <CategoryPie data={pieData} />
      </div>

      {/* Recent tables row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <RecentLeadsTable leads={recentLeads} />
        <RecentInvoicesTable invoices={recentInvoices} />
      </div>

      {/* Best sellers */}
      <BestSellersTable products={bestSellers} />
    </div>
  )
}
