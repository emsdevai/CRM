'use client'

import { useState } from 'react'
import { cn, formatCurrency } from '@/lib/utils'

const RADIUS = 46
const LENGTH = 2 * Math.PI * RADIUS
const GAP = 3 // the sliver of space between two slices, in the same units

/**
 * Revenue by category as a ring. Pointing at a slice or at its line in the
 * list lifts that slice and shows its figures in the middle.
 */
export function CategoryDonut({ data }: { data: { category: string; revenue: number; fill: string }[] }) {
  const [active, setActive] = useState<number | null>(null)
  const total = data.reduce((sum, d) => sum + d.revenue, 0)

  let offset = 0
  const slices = data.map((entry) => {
    const share = total > 0 ? entry.revenue / total : 0
    const slice = { ...entry, share, start: offset, length: Math.max(0, share * LENGTH - GAP) }
    offset += share * LENGTH
    return slice
  })

  const shown = active !== null ? slices[active] : null

  return (
    <section className="reveal flex h-full flex-col rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6" aria-labelledby="category-title">
      <h2 id="category-title" className="text-base font-semibold tracking-tight text-zinc-900">
        What is selling
      </h2>

      {slices.length === 0 || total === 0 ? (
        <p className="flex flex-1 items-center justify-center py-10 text-sm text-zinc-400">No sales yet</p>
      ) : (
        <>
          <div className="relative mx-auto mt-3 h-48 w-48">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" onMouseLeave={() => setActive(null)}>
              {slices.map((slice, index) => (
                <circle
                  key={slice.category}
                  cx="60"
                  cy="60"
                  r={RADIUS}
                  fill="none"
                  stroke={slice.fill}
                  strokeWidth={active === index ? 17 : 12}
                  strokeLinecap="butt"
                  strokeDasharray={`${slice.length} ${LENGTH - slice.length}`}
                  strokeDashoffset={-slice.start}
                  opacity={active === null || active === index ? 1 : 0.35}
                  className="cursor-pointer transition-all duration-300 ease-out"
                  onMouseEnter={() => setActive(index)}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
              <span className="max-w-full truncate text-xs text-zinc-500">{shown ? shown.category : 'All categories'}</span>
              <span className="font-display text-xl font-semibold leading-tight tracking-tight text-zinc-900">
                {formatCurrency(shown ? shown.revenue : total)}
              </span>
              {shown && <span className="text-xs font-medium text-zinc-500">{(shown.share * 100).toFixed(1)}%</span>}
            </div>
          </div>

          <ul className="mt-4 space-y-0.5" onMouseLeave={() => setActive(null)}>
            {slices.map((slice, index) => (
              <li key={slice.category}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700',
                    active === index ? 'bg-zinc-100' : 'hover:bg-zinc-50',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: slice.fill }} aria-hidden="true" />
                    <span className="truncate text-sm text-zinc-700">{slice.category}</span>
                  </span>
                  <span className="flex-none text-sm font-medium tabular-nums text-zinc-500">{(slice.share * 100).toFixed(1)}%</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
