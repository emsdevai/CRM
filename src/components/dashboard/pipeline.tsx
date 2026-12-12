import Link from 'next/link'
import { formatCurrency } from '@/lib/utils'

// Same colours as the stage badges, so a stage looks the same everywhere.
const STAGE_COLOR: Record<string, string> = {
  New: '#a3978a',
  Contacted: '#0ea5e9',
  Qualified: '#8b5cf6',
  'Quotation Sent': '#f59e0b',
  Negotiation: '#f97316',
  Won: '#10b981',
  Lost: '#ef4444',
}

/** The lead pipeline: one bar per stage, each opening that stage's leads. */
export function Pipeline({ stages }: { stages: { stage: string; count: number; value: number }[] }) {
  const max = Math.max(...stages.map((s) => s.count), 1)
  const open = stages.filter((s) => s.stage !== 'Won' && s.stage !== 'Lost')
  const openCount = open.reduce((sum, s) => sum + s.count, 0)
  const openValue = open.reduce((sum, s) => sum + s.value, 0)

  return (
    <section className="reveal flex h-full flex-col rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6" aria-labelledby="pipeline-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="pipeline-title" className="text-base font-semibold tracking-tight text-zinc-900">
          Pipeline
        </h2>
        <p className="text-sm text-zinc-500">
          <span className="font-semibold text-zinc-800">{openCount}</span> in play
          {openValue > 0 && (
            <>
              , worth <span className="font-semibold text-zinc-800">{formatCurrency(openValue)}</span>
            </>
          )}
        </p>
      </div>

      <ul className="mt-4 flex flex-1 flex-col justify-between gap-1">
        {stages.map((item, index) => {
          const color = STAGE_COLOR[item.stage] ?? '#a3978a'
          const width = item.count > 0 ? Math.max(6, (item.count / max) * 100) : 0
          return (
            <li key={item.stage}>
              <Link
                href={`/leads?stage=${encodeURIComponent(item.stage)}`}
                className="group grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 sm:grid-cols-[8.5rem_1fr_auto]"
              >
                <span className="flex items-center gap-2 truncate text-sm font-medium text-zinc-700 group-hover:text-zinc-900">
                  <span className="h-2 w-2 flex-none rounded-full" style={{ background: color }} aria-hidden="true" />
                  {item.stage}
                </span>
                <span className="relative block h-7 overflow-hidden rounded-lg bg-zinc-100">
                  <span
                    className="grow-x absolute inset-y-0 left-0 rounded-lg transition-[filter] duration-300 group-hover:brightness-110 group-hover:saturate-150"
                    style={
                      {
                        width: `${width}%`,
                        background: `linear-gradient(90deg, ${color}99, ${color})`,
                        boxShadow: `0 6px 14px -8px ${color}`,
                        '--d': `${0.15 + index * 0.07}s`,
                      } as React.CSSProperties
                    }
                  />
                  {item.value > 0 && (
                    <span className="absolute inset-y-0 right-2 flex items-center text-[11px] font-medium text-zinc-500 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                      {formatCurrency(item.value)}
                    </span>
                  )}
                </span>
                <span className="w-7 text-right font-display text-base font-semibold tabular-nums text-zinc-900">
                  {item.count}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
