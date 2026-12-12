import Link from 'next/link'
import { formatCurrency } from '@/lib/utils'
import { CountUp } from '@/components/dashboard/count-up'

const RADIUS = 52
const LENGTH = 2 * Math.PI * RADIUS

/**
 * This month's collected revenue as a ring. With a target set (Admin → team),
 * the ring fills towards a twelfth of the yearly target; without one it is
 * measured against last month, and says so.
 */
export function MonthRing({
  monthName,
  revenue,
  lastMonth,
  annualTarget,
}: {
  monthName: string
  revenue: number
  lastMonth: number
  annualTarget: number | null
}) {
  const monthlyTarget = annualTarget && annualTarget > 0 ? annualTarget / 12 : 0
  const goal = monthlyTarget > 0 ? monthlyTarget : lastMonth
  const share = goal > 0 ? revenue / goal : revenue > 0 ? 1 : 0
  const fill = Math.max(0, Math.min(1, share))
  const percent = Math.round(share * 100)

  const against =
    monthlyTarget > 0
      ? `of the ${formatCurrency(Math.round(monthlyTarget))} monthly target`
      : lastMonth > 0
        ? `of last month's ${formatCurrency(lastMonth)}`
        : 'No earlier month to compare with yet'

  return (
    <Link
      href="/invoices"
      className="settle-in group flex h-full flex-col rounded-3xl border border-zinc-200 bg-white p-5 slab-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 sm:p-6"
      style={{ '--d': '0.1s' } as React.CSSProperties}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-zinc-900">Collected in {monthName}</h2>
      </div>

      <div className="mt-4 flex flex-1 items-center gap-5">
        <div className="relative h-32 w-32 flex-none sm:h-36 sm:w-36">
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
            <defs>
              <linearGradient id="month-ring" x1="0" x2="1" y1="0" y2="1">
                <stop offset="0%" stopColor="#e0bf5c" />
                <stop offset="100%" stopColor="#9c4a1a" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r={RADIUS} fill="none" stroke="#f3efe9" strokeWidth="11" />
            <circle
              cx="60"
              cy="60"
              r={RADIUS}
              fill="none"
              stroke="url(#month-ring)"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={LENGTH}
              strokeDashoffset={LENGTH * (1 - fill)}
              className="draw"
              style={{ '--len': LENGTH, '--d': '0.35s' } as React.CSSProperties}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display text-2xl font-semibold leading-none tracking-tight text-zinc-900 sm:text-3xl">
              <CountUp value={goal > 0 ? percent : 0} format="number" />%
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <p className="font-display text-2xl font-semibold leading-tight tracking-tight text-zinc-900 sm:text-[1.75rem]">
            <CountUp value={revenue} format="currency" />
          </p>
          <p className="mt-1.5 text-sm leading-snug text-zinc-500">{against}</p>
        </div>
      </div>

      <p className="mt-4 text-xs font-medium text-blue-700 opacity-80 transition-opacity group-hover:opacity-100">
        Open invoices
      </p>
    </Link>
  )
}
