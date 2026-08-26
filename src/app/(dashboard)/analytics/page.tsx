import Link from 'next/link'
import Image from 'next/image'
import { Package } from 'lucide-react'
import { PageHeader } from '@/components/shared/page-header'
import { SalesChart } from '@/components/analytics/sales-chart'
import { CategoryPie } from '@/components/analytics/category-pie'
import { LeaderboardTable } from '@/components/analytics/leaderboard-table'
import { LeadSourceChart } from '@/components/analytics/lead-source-chart'
import { getRevenueByCategory, getCurrentProfile } from '@/lib/actions/dashboard'
import {
  getSalesTrendForRange,
  getLeaderboard,
  getLeadSourceBreakdown,
  getInventoryStats,
  getMonthlyFinancials,
  type MonthlyFinancialRow,
} from '@/lib/actions/analytics'
import { createClient } from '@/lib/supabase/server'
import { formatCurrency } from '@/lib/utils'

// ---------------------------------------------------------------------------
// Category colours
// ---------------------------------------------------------------------------
const CATEGORY_COLORS: Record<string, string> = {
  'Living Room': '#0ea5e9',
  Bedroom:       '#3b82f6',
  Dining:        '#f59e0b',
  Office:        '#8b5cf6',
  Outdoor:       '#06b6d4',
  Storage:       '#ec4899',
  Decor:         '#f97316',
  Uncategorized: '#a1a1aa',
}

const SOURCE_COLORS = [
  '#1D4ED8', '#0ea5e9', '#f59e0b', '#8b5cf6',
  '#06b6d4', '#ec4899', '#f97316', '#a1a1aa',
]

// ---------------------------------------------------------------------------
// Parse range from searchParams
// ---------------------------------------------------------------------------
function parseRange(raw: string | string[] | undefined): number {
  const val = Array.isArray(raw) ? raw[0] : raw
  const map: Record<string, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
    'month': 30,
  }
  return map[val ?? ''] ?? 30
}

function rangeLabel(days: number): string {
  if (days === 7) return 'Last 7 Days'
  if (days === 30) return 'Last 30 Days'
  if (days === 90) return 'Last 90 Days'
  return `Last ${days} Days`
}

// ---------------------------------------------------------------------------
// DateRangeTabs — server-rendered links (no client JS needed)
// ---------------------------------------------------------------------------
function DateRangeTabs({ current }: { current: string }) {
  const options = [
    { label: '7 Days', value: '7d' },
    { label: '30 Days', value: '30d' },
    { label: '90 Days', value: '90d' },
    { label: 'This Month', value: 'month' },
  ]
  const effective = current || '30d'

  return (
    <div className="flex items-center gap-1 bg-zinc-100 rounded-xl p-1 flex-wrap">
      {options.map((opt) => {
        const isActive = effective === opt.value
        return (
          <Link
            key={opt.value}
            href={`/analytics?range=${opt.value}`}
            className={
              isActive
                ? 'px-4 py-2 text-sm font-medium text-zinc-900 bg-white rounded-lg shadow-sm border border-zinc-200'
                : 'px-4 py-2 text-sm font-medium text-zinc-500 hover:text-zinc-700 rounded-lg transition-colors'
            }
          >
            {opt.label}
          </Link>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inventory section (server component)
// ---------------------------------------------------------------------------
function InventorySection({
  distribution,
  lowStock,
}: {
  distribution: { status: string; count: number }[]
  lowStock: Array<{
    id: string
    name: string
    sku: string
    stock: number
    reorder_level: number
    category: string | null
    image_url: string | null
  }>
}) {
  const STATUS_COLORS: Record<string, string> = {
    'In Stock':    '#10b981',
    'Low Stock':   '#f59e0b',
    'Out of Stock': '#ef4444',
  }
  const total = distribution.reduce((s, d) => s + d.count, 0)

  return (
    <div className="space-y-4">
      <h2 className="text-sm font-semibold text-zinc-900">Inventory Status</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Distribution */}
        <div className="bg-white rounded-xl border border-zinc-200 p-5">
          <h3 className="text-sm font-semibold text-zinc-900 mb-4">Stock Distribution</h3>
          <div className="space-y-3">
            {distribution.map((d) => {
              const pct = total > 0 ? (d.count / total) * 100 : 0
              return (
                <div key={d.status}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ background: STATUS_COLORS[d.status] ?? '#a1a1aa' }}
                      />
                      <span className="text-sm text-zinc-600">{d.status}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900 tabular-nums">
                        {d.count}
                      </span>
                      <span className="text-xs text-zinc-400">({pct.toFixed(0)}%)</span>
                    </div>
                  </div>
                  <div className="h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        background: STATUS_COLORS[d.status] ?? '#a1a1aa',
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
          <p className="mt-4 text-xs text-zinc-400">{total} total SKUs tracked</p>
        </div>

        {/* Low stock list */}
        <div className="bg-white rounded-xl border border-zinc-200 flex flex-col overflow-hidden">
          <div className="px-5 pt-5 pb-3 flex-shrink-0">
            <h3 className="text-sm font-semibold text-zinc-900">
              Low / Out of Stock{lowStock.length > 0 ? ` (${lowStock.length})` : ''}
            </h3>
          </div>
          <div className="overflow-y-auto max-h-64 flex-1">
            {lowStock.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-zinc-400">
                All products are well-stocked
              </p>
            ) : (
              <table className="w-full text-sm">
                <tbody className="divide-y divide-zinc-50">
                  {lowStock.map((p) => (
                    <tr key={p.id} className="hover:bg-zinc-50/50 transition-colors">
                      <td className="px-5 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-md overflow-hidden bg-zinc-100 flex-shrink-0 flex items-center justify-center border border-zinc-100">
                            {p.image_url ? (
                              <Image
                                src={p.image_url}
                                alt={p.name}
                                width={32}
                                height={32}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Package className="w-3.5 h-3.5 text-zinc-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-zinc-900 leading-tight truncate max-w-[120px]">
                              {p.name}
                            </p>
                            <p className="text-xs text-zinc-400">{p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <span
                          className={
                            p.stock <= 0
                              ? 'text-xs font-bold text-red-600'
                              : 'text-xs font-bold text-amber-600'
                          }
                        >
                          {p.stock <= 0 ? 'Out of Stock' : `${p.stock} left`}
                        </span>
                        <p className="text-xs text-zinc-400">Reorder at {p.reorder_level}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Analytics tabs (Revenue | Margin & Profit) — server-side URL param switching
// ---------------------------------------------------------------------------
function AnalyticsTabs({ current, range }: { current: string; range: string }) {
  const tabs = [
    { label: 'Revenue', value: 'revenue' },
    { label: 'Margin & Profit', value: 'profit' },
  ]
  return (
    <div className="flex items-center gap-1 bg-zinc-100 rounded-xl p-1">
      {tabs.map((tab) => {
        const isActive = current === tab.value || (tab.value === 'revenue' && !current)
        const rangeParam = range ? `&range=${range}` : ''
        return (
          <Link
            key={tab.value}
            href={`/analytics?tab=${tab.value}${rangeParam}`}
            className={
              isActive
                ? 'px-4 py-2 text-sm font-medium text-zinc-900 bg-white rounded-lg shadow-sm border border-zinc-200'
                : 'px-4 py-2 text-sm font-medium text-zinc-500 hover:text-zinc-700 rounded-lg transition-colors'
            }
          >
            {tab.label}
          </Link>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Margin & Profit section — month-wise table + KPI cards
// ---------------------------------------------------------------------------
function ProfitSection({ rows }: { rows: MonthlyFinancialRow[] }) {
  const totRevenue   = rows.reduce((s, r) => s + r.revenue, 0)
  const totCogs      = rows.reduce((s, r) => s + r.cogs, 0)
  const totProfit    = totRevenue - totCogs
  const avgMargin    = totRevenue > 0 ? Math.round((totProfit / totRevenue) * 1000) / 10 : 0

  return (
    <div className="space-y-5">
      {/* KPI summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-zinc-200 p-4">
          <p className="text-xs font-medium text-zinc-500 mb-1">Total Revenue</p>
          <p className="text-xl font-bold tabular-nums text-zinc-900">{formatCurrency(totRevenue)}</p>
          <p className="text-xs text-zinc-400 mt-0.5">Paid invoices · 12 mo</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4">
          <p className="text-xs font-medium text-zinc-500 mb-1">Cost of Goods</p>
          <p className="text-xl font-bold tabular-nums text-red-600">{formatCurrency(totCogs)}</p>
          <p className="text-xs text-zinc-400 mt-0.5">Based on product cost prices</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4">
          <p className="text-xs font-medium text-zinc-500 mb-1">Gross Profit</p>
          <p className={`text-xl font-bold tabular-nums ${totProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
            {formatCurrency(totProfit)}
          </p>
          <p className="text-xs text-zinc-400 mt-0.5">Revenue − Cost</p>
        </div>
        <div className="bg-white rounded-xl border border-zinc-200 p-4">
          <p className="text-xs font-medium text-zinc-500 mb-1">Avg Gross Margin</p>
          <p className={`text-xl font-bold tabular-nums ${avgMargin >= 30 ? 'text-emerald-600' : avgMargin >= 15 ? 'text-amber-600' : 'text-red-600'}`}>
            {avgMargin}%
          </p>
          <p className="text-xs text-zinc-400 mt-0.5">12-month average</p>
        </div>
      </div>

      {/* Month-wise table */}
      <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
        <div className="px-5 pt-5 pb-3">
          <h3 className="text-sm font-semibold text-zinc-900">Month-wise Revenue vs Profit</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Revenue (paid invoices) minus cost of goods sold = gross profit
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[600px]">
            <thead>
              <tr className="border-b border-zinc-100 bg-zinc-50/80">
                <th className="px-5 py-2.5 text-left text-xs font-medium text-zinc-500">Month</th>
                <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Revenue</th>
                <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Cost of Goods</th>
                <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Gross Profit</th>
                <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Margin %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-50">
              {rows.map((row) => (
                <tr key={row.month} className="hover:bg-zinc-50/40 transition-colors">
                  <td className="px-5 py-3 text-sm font-medium text-zinc-800">{row.monthLabel}</td>
                  <td className="px-5 py-3 text-right text-sm text-zinc-700 tabular-nums">
                    {row.revenue > 0 ? formatCurrency(row.revenue) : <span className="text-zinc-300">—</span>}
                  </td>
                  <td className="px-5 py-3 text-right text-sm text-red-600 tabular-nums">
                    {row.cogs > 0 ? formatCurrency(row.cogs) : <span className="text-zinc-300">—</span>}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    <span className={`text-sm font-semibold ${row.grossProfit > 0 ? 'text-emerald-600' : row.grossProfit < 0 ? 'text-red-600' : 'text-zinc-300'}`}>
                      {row.revenue > 0 ? formatCurrency(row.grossProfit) : '—'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {row.revenue > 0 ? (
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                        row.marginPct >= 30 ? 'bg-emerald-50 text-emerald-700' :
                        row.marginPct >= 15 ? 'bg-amber-50 text-amber-700' :
                        'bg-red-50 text-red-700'
                      }`}>
                        {row.marginPct}%
                      </span>
                    ) : <span className="text-zinc-300 text-sm">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            {/* Footer row with totals */}
            <tfoot>
              <tr className="border-t-2 border-zinc-200 bg-zinc-50">
                <td className="px-5 py-3 text-xs font-bold text-zinc-600 uppercase tracking-wide">Total</td>
                <td className="px-5 py-3 text-right text-sm font-bold text-zinc-900 tabular-nums">{formatCurrency(totRevenue)}</td>
                <td className="px-5 py-3 text-right text-sm font-bold text-red-600 tabular-nums">{formatCurrency(totCogs)}</td>
                <td className="px-5 py-3 text-right text-sm font-bold text-emerald-700 tabular-nums">{formatCurrency(totProfit)}</td>
                <td className="px-5 py-3 text-right">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                    avgMargin >= 30 ? 'bg-emerald-100 text-emerald-800' :
                    avgMargin >= 15 ? 'bg-amber-100 text-amber-800' :
                    'bg-red-100 text-red-800'
                  }`}>
                    {avgMargin}%
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {rows.every((r) => r.revenue === 0) && (
          <p className="px-5 py-8 text-center text-sm text-zinc-400">
            No paid invoices found in the last 12 months
          </p>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Best sellers table (top 10) — fetched inline
// ---------------------------------------------------------------------------
async function BestSellersSection() {
  const db = await createClient()
  const { data: products } = await db
    .from('products')
    .select('id, name, sku, category, price, sold_count, stock')
    .order('sold_count', { ascending: false })
    .limit(10)

  return (
    <div className="bg-white rounded-xl border border-zinc-200">
      <div className="px-5 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-zinc-900">Top 10 Best Sellers</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-100">
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">#</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400">Product</th>
              <th className="text-left px-5 py-2 text-xs font-medium text-zinc-400 hidden sm:table-cell">
                Category
              </th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400">Price</th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400">Sold</th>
              <th className="text-right px-5 py-2 text-xs font-medium text-zinc-400 hidden md:table-cell">
                Stock
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-50">
            {(products ?? []).map((p, idx) => (
              <tr key={p.id} className="hover:bg-zinc-50/50 transition-colors">
                <td className="px-5 py-3 text-xs font-bold text-zinc-400 tabular-nums">
                  {String(idx + 1).padStart(2, '0')}
                </td>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-100 flex-shrink-0 flex items-center justify-center border border-zinc-100">
                      {p.image_url ? (
                        <Image
                          src={p.image_url}
                          alt={p.name}
                          width={36}
                          height={36}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-4 h-4 text-zinc-300" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-900">{p.name}</p>
                      <p className="text-xs text-zinc-400">{p.sku}</p>
                    </div>
                  </div>
                </td>
                <td className="px-5 py-3 hidden sm:table-cell text-sm text-zinc-500">
                  {p.category ?? '—'}
                </td>
                <td className="px-5 py-3 text-right text-sm font-semibold text-zinc-900 tabular-nums">
                  {formatCurrency(p.price)}
                </td>
                <td className="px-5 py-3 text-right text-sm font-bold text-blue-600 tabular-nums">
                  {p.sold_count}
                </td>
                <td className="px-5 py-3 text-right hidden md:table-cell text-sm text-zinc-600 tabular-nums">
                  {p.stock}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(!products || products.length === 0) && (
          <p className="px-5 py-8 text-center text-sm text-zinc-400">No product data</p>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const params = await searchParams
  const rangeKey = Array.isArray(params.range) ? params.range[0] : (params.range ?? '')
  const rangeDays = parseRange(rangeKey)
  const activeTab = Array.isArray(params.tab) ? params.tab[0] : (params.tab ?? 'revenue')
  const isProfitTab = activeTab === 'profit'

  // Parallel data fetch
  const [
    profileResult,
    salesTrendResult,
    categoryResult,
    leaderboardResult,
    sourceResult,
    inventoryResult,
    monthlyFinancialsResult,
  ] = await Promise.all([
    getCurrentProfile(),
    getSalesTrendForRange(rangeDays),
    getRevenueByCategory(),
    getLeaderboard(rangeDays),
    getLeadSourceBreakdown(rangeDays),
    getInventoryStats(),
    getMonthlyFinancials(),
  ])

  const profile = profileResult.data
  const salesTrend = salesTrendResult.data
  const categoryRevenue = categoryResult.data
  const leaderboard = leaderboardResult.data
  const leadSources = sourceResult.data
  const inventory = inventoryResult.data
  const monthlyFinancials = monthlyFinancialsResult.data

  const pieData = categoryRevenue.map((c) => ({
    category: c.category,
    revenue: c.revenue,
    fill: CATEGORY_COLORS[c.category] ?? '#a1a1aa',
  }))

  const sourceChartData = leadSources.map((s, i) => ({
    source: s.source,
    count: s.count,
    fill: SOURCE_COLORS[i % SOURCE_COLORS.length],
  }))

  const showLeaderboard = profile?.role !== 'salesperson'
  const showProfitTab   = profile?.role !== 'salesperson'

  return (
    <div className="space-y-6">
      {/* Header + tabs + date range */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <PageHeader
            title="Analytics"
            description={isProfitTab
              ? 'Margin & profit analysis — last 12 months'
              : `Showing data for ${rangeLabel(rangeDays).toLowerCase()}`}
          />
          {/* Date range only applies to revenue tab */}
          {!isProfitTab && <DateRangeTabs current={rangeKey} />}
        </div>

        {/* Tab switcher — manager/admin only */}
        {showProfitTab && (
          <AnalyticsTabs current={activeTab} range={rangeKey} />
        )}
      </div>

      {/* ── Margin & Profit tab ─────────────────────────────────────────────── */}
      {isProfitTab && showProfitTab && (
        <ProfitSection rows={monthlyFinancials} />
      )}

      {/* ── Revenue tab (default) ───────────────────────────────────────────── */}
      {!isProfitTab && (
        <>
          {/* Full-width sales trend */}
          <SalesChart
            data={salesTrend.map((d) => ({ date: d.date, revenue: d.revenue }))}
            title={`Sales Trend — ${rangeLabel(rangeDays)}`}
            height={260}
          />

          {/* Revenue by category + Lead source breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <CategoryPie data={pieData} />
            <div className="bg-white rounded-xl border border-zinc-200 p-5">
              <h3 className="text-sm font-semibold text-zinc-900 mb-4">Lead Source Breakdown</h3>
              <LeadSourceChart data={sourceChartData} />
            </div>
          </div>

          {/* Leaderboard — manager/admin only */}
          {showLeaderboard && (
            <div className="bg-white rounded-xl border border-zinc-200">
              <div className="px-5 pt-5 pb-3">
                <h2 className="text-sm font-semibold text-zinc-900">Sales Leaderboard</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Performance for {rangeLabel(rangeDays).toLowerCase()}
                </p>
              </div>
              <div className="px-5 pb-5">
                <LeaderboardTable entries={leaderboard} type="salesperson" />
              </div>
            </div>
          )}

          {/* Inventory section */}
          {inventory && (
            <InventorySection
              distribution={inventory.distribution}
              lowStock={inventory.lowStock}
            />
          )}

          {/* Best sellers */}
          <BestSellersSection />
        </>
      )}
    </div>
  )
}
