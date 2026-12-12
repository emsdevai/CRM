'use client'

import { useMemo, useState } from 'react'
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cn, formatCurrency } from '@/lib/utils'
import { CountUp } from '@/components/dashboard/count-up'

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
] as const

const day = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(new Date(`${iso}T00:00:00Z`))

function compact(value: number): string {
  if (value >= 1_00_00_000) return `₹${(value / 1_00_00_000).toFixed(1)}Cr`
  if (value >= 1_00_000) return `₹${(value / 1_00_000).toFixed(1)}L`
  if (value >= 1_000) return `₹${Math.round(value / 1_000)}K`
  return `₹${value}`
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: { date: string; revenue: number; count: number } }> }) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload
  return (
    <div className="rounded-xl border border-zinc-200 bg-white/95 px-3 py-2 shadow-[var(--shadow-slab-hover)] backdrop-blur">
      <p className="text-xs text-zinc-500">{day(point.date, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
      <p className="font-display text-base font-semibold text-zinc-900">{formatCurrency(point.revenue)}</p>
      <p className="text-xs text-zinc-500">{point.count === 1 ? '1 invoice' : `${point.count} invoices`}</p>
    </div>
  )
}

/**
 * Collected revenue, day by day, with a switch for how far back to look.
 * `data` has only the days that had invoices; days without are filled in as
 * zero so that a quiet week looks quiet.
 */
export function RevenuePanel({ data, today }: { data: { date: string; revenue: number; count: number }[]; today: string }) {
  const [days, setDays] = useState<number>(30)
  const [active, setActive] = useState<number | null>(null)

  const series = useMemo(() => {
    const byDate = new Map(data.map((d) => [d.date, d]))
    const end = new Date(`${today}T00:00:00Z`)
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(end)
      date.setUTCDate(end.getUTCDate() - (days - 1 - index))
      const iso = date.toISOString().slice(0, 10)
      return { date: iso, revenue: byDate.get(iso)?.revenue ?? 0, count: byDate.get(iso)?.count ?? 0 }
    })
  }, [data, days, today])

  const total = series.reduce((sum, d) => sum + d.revenue, 0)
  const invoices = series.reduce((sum, d) => sum + d.count, 0)
  const best = series.reduce((top, d) => (d.revenue > top.revenue ? d : top), series[0])

  return (
    <section className="reveal flex h-full flex-col rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6" aria-labelledby="revenue-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="revenue-title" className="text-base font-semibold tracking-tight text-zinc-900">
            Money collected
          </h2>
          <p className="mt-1 font-display text-3xl font-semibold leading-none tracking-tight text-zinc-900">
            <CountUp key={days} value={total} format="currency" duration={700} />
          </p>
          <p className="mt-1.5 text-sm text-zinc-500">
            {invoices === 0
              ? `No paid invoices in the last ${days} days`
              : `${invoices === 1 ? '1 invoice' : `${invoices} invoices`}, best day ${day(best.date, { day: 'numeric', month: 'short' })}`}
          </p>
        </div>

        {/* How far back */}
        <div className="flex rounded-full bg-zinc-100 p-1" role="group" aria-label="Period">
          {RANGES.map((range) => (
            <button
              key={range.days}
              type="button"
              onClick={() => setDays(range.days)}
              aria-pressed={days === range.days}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-200',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700',
                days === range.days
                  ? 'bg-white text-zinc-900 shadow-[0_2px_8px_-2px_rgb(67_33_15/0.25)]'
                  : 'text-zinc-500 hover:text-zinc-800',
              )}
            >
              {range.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 min-h-[220px] flex-1">
        <ResponsiveContainer width="100%" height={240}>
          <BarChart
            data={series}
            margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
            barCategoryGap={days === 30 ? '22%' : '30%'}
            onMouseMove={(state) => {
              const index = Number(state?.activeTooltipIndex)
              setActive(state?.isTooltipActive && Number.isFinite(index) ? index : null)
            }}
            onMouseLeave={() => setActive(null)}
          >
            <defs>
              <linearGradient id="revenue-bar" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c66f31" />
                <stop offset="100%" stopColor="#9c4a1a" />
              </linearGradient>
              <linearGradient id="revenue-bar-active" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f0d98c" />
                <stop offset="100%" stopColor="#c79a33" />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => day(value, { day: 'numeric', month: 'short' })}
              tick={{ fontSize: 11, fill: '#a3978a' }}
              axisLine={{ stroke: '#e7e1d8' }}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={28}
              dy={4}
            />
            <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: '#a3978a' }} axisLine={false} tickLine={false} width={52} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgb(224 191 92 / 0.14)', radius: 8 }} />
            <Bar dataKey="revenue" radius={[6, 6, 2, 2]} minPointSize={2} animationDuration={700} animationEasing="ease-out">
              {series.map((point, index) => (
                <Cell
                  key={point.date}
                  fill={point.revenue === 0 ? '#e7e1d8' : active === index ? 'url(#revenue-bar-active)' : 'url(#revenue-bar)'}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
