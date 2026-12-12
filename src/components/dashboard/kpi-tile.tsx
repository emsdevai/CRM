import Link from 'next/link'
import { type LucideIcon, ArrowUpRight, TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountUp } from '@/components/dashboard/count-up'
import { Spotlight } from '@/components/dashboard/spotlight'

interface KpiTileProps {
  title: string
  value: number
  format: 'currency' | 'number' | 'percent'
  icon: LucideIcon
  href: string
  /** Percentage change against last month. */
  change?: number
  /** One line under the figure when there is no change to show. */
  note?: string
  /** Recent daily values, oldest first; drawn as a small line. */
  spark?: number[]
  /** Seconds to wait before settling in. */
  delay?: number
}

function sparkPath(values: number[], width: number, height: number): string {
  const max = Math.max(...values, 1)
  const step = width / Math.max(1, values.length - 1)
  return values
    .map((value, index) => {
      const x = index * step
      const y = height - 2 - (value / max) * (height - 4)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

/** One headline figure: counts up, lights up under the pointer, and opens its page. */
export function KpiTile({ title, value, format, icon: Icon, href, change, note, spark, delay = 0 }: KpiTileProps) {
  const isPositive = typeof change === 'number' && change >= 0
  const sparkId = `kpi-spark-${title.replace(/[^a-z0-9]/gi, '').toLowerCase()}`
  const hasSpark = !!spark && spark.length > 1 && spark.some((v) => v > 0)

  return (
    <Link
      href={href}
      className="settle-in group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
      style={{ '--d': `${delay}s` } as React.CSSProperties}
    >
      <Spotlight
        color="rgb(224 191 92 / 0.28)"
        size="16rem"
        className="slab-lift h-full overflow-hidden rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5"
      >
        <div className="relative z-10 flex items-start justify-between gap-2">
          <p className="text-[13px] font-medium leading-tight text-zinc-500">{title}</p>
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-gradient-to-br from-blue-100 to-blue-50 ring-1 ring-blue-700/10 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 sm:h-10 sm:w-10">
            <Icon className="h-[18px] w-[18px] text-blue-700 sm:h-5 sm:w-5" aria-hidden="true" />
          </div>
        </div>

        <div className="relative z-10 mt-3 flex items-end justify-between gap-3">
          <p className="flex-none font-display text-2xl font-semibold leading-none tracking-tight text-zinc-900 sm:text-[1.75rem]">
            <CountUp value={value} format={format} />
          </p>
          {/* The last 30 days, drawn in as the tile appears (where there is room). */}
          {hasSpark && (
            <svg viewBox="0 0 120 36" preserveAspectRatio="none" className="hidden h-8 min-w-0 max-w-[7rem] flex-1 xl:block" aria-hidden="true">
              <defs>
                <linearGradient id={sparkId} x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="#e0bf5c" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#ad5a22" />
                </linearGradient>
              </defs>
              <path
                d={sparkPath(spark!, 120, 36)}
                pathLength={1}
                fill="none"
                stroke={`url(#${sparkId})`}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                strokeDasharray={1}
                className="draw"
                style={{ '--d': `${delay + 0.3}s` } as React.CSSProperties}
              />
            </svg>
          )}
        </div>

        <div className="relative z-10 mt-3 flex min-h-[1.5rem] flex-wrap items-center gap-x-1.5 gap-y-1">
          {typeof change === 'number' ? (
            <>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
                  isPositive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600',
                )}
              >
                {isPositive ? <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> : <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
                {isPositive ? '+' : ''}
                {change.toFixed(1)}%
              </span>
              <span className="text-xs text-zinc-400">vs last month</span>
            </>
          ) : (
            note && <span className="text-xs text-zinc-400">{note}</span>
          )}
        </div>

        <ArrowUpRight
          className="absolute bottom-3 right-3 z-10 h-4 w-4 translate-y-1 text-blue-700 opacity-0 transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100"
          aria-hidden="true"
        />
      </Spotlight>
    </Link>
  )
}
