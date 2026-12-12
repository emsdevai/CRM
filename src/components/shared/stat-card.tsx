import { type LucideIcon, TrendingUp, TrendingDown } from 'lucide-react'
import { cn } from '@/lib/utils'

interface StatCardProps {
  title: string
  value: string
  change?: number   // percentage change; positive = green, negative = red
  icon: LucideIcon
  suffix?: string
  loading?: boolean
  className?: string
}

export function StatCard({
  title,
  value,
  change,
  icon: Icon,
  suffix,
  loading = false,
  className,
}: StatCardProps) {
  const isPositive = typeof change === 'number' && change >= 0

  if (loading) {
    return (
      <div
        className={cn(
          'bg-white rounded-2xl border border-zinc-200 p-5 animate-pulse',
          className,
        )}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="h-4 w-28 bg-zinc-100 rounded" />
          <div className="w-10 h-10 bg-zinc-100 rounded-xl" />
        </div>
        <div className="h-8 w-32 bg-zinc-100 rounded mb-2" />
        <div className="h-4 w-20 bg-zinc-100 rounded" />
      </div>
    )
  }

  return (
    <div
      className={cn(
        'slab-lift group relative overflow-hidden bg-white rounded-2xl border border-zinc-200 p-4 sm:p-5',
        className,
      )}
    >
      {/* A wash of warm light in the corner the icon sits in. */}
      <div
        className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-gold-200/40 blur-2xl transition-opacity duration-300 group-hover:opacity-100 sm:opacity-70"
        aria-hidden="true"
      />

      {/* Header row */}
      <div className="relative flex items-start justify-between gap-2 mb-3">
        <p className="text-[13px] font-medium text-zinc-500 leading-tight">
          {title}
        </p>
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-100 to-blue-50 ring-1 ring-blue-700/10 sm:h-10 sm:w-10">
          <Icon className="h-[18px] w-[18px] text-blue-700 sm:h-5 sm:w-5" />
        </div>
      </div>

      {/* Value */}
      <p className="relative font-display text-2xl font-semibold tracking-tight text-zinc-900 leading-none tabular-nums sm:text-[1.75rem]">
        {value}
        {suffix && (
          <span className="text-base font-medium text-zinc-500 ml-1">
            {suffix}
          </span>
        )}
      </p>

      {/* Change indicator */}
      {typeof change === 'number' && (
        <div className="relative mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
              isPositive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600',
            )}
          >
            {isPositive ? (
              <TrendingUp className="w-3.5 h-3.5" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5" />
            )}
            {isPositive ? '+' : ''}
            {change.toFixed(1)}%
          </span>
          <span className="text-xs text-zinc-400">vs last month</span>
        </div>
      )}
    </div>
  )
}
