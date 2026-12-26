'use client'

// Small pieces shared by the export button and the Data & Reports tab.

import type { Progress } from '@/lib/export/backup'
import type { DateRange } from '@/lib/export/sales'
import { cn } from '@/lib/utils'
import { percentOf } from './use-task'

export const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50'
export const plainButton =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50'

export function DateFields({ range, onChange, disabled }: { range: DateRange; onChange: (range: DateRange) => void; disabled?: boolean }) {
  const field = (key: 'from' | 'to', label: string) => (
    <label className="min-w-0 flex-1 text-xs font-medium text-zinc-600">
      {label}
      <input
        type="date"
        value={range[key] ?? ''}
        min={key === 'to' ? range.from || undefined : undefined}
        max={key === 'from' ? range.to || undefined : undefined}
        disabled={disabled}
        onChange={(event) => onChange({ ...range, [key]: event.target.value })}
        className="mt-1 block w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm font-normal text-zinc-900 focus:border-blue-700 focus:outline-none disabled:opacity-50"
      />
    </label>
  )
  return <div className="flex gap-2">{field('from', 'From')}{field('to', 'To')}</div>
}

/** The message to show for dates that cannot be used, or null. */
export function dateProblem(range: DateRange, required: boolean): string | null {
  if (required && (!range.from || !range.to)) return 'Choose the from and to dates first'
  if (range.from && range.to && range.from > range.to) return 'The "from" date is after the "to" date'
  return null
}

export function ProgressLine({ progress, className }: { progress: Progress; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)} role="status">
      <div className="flex justify-between gap-3 text-xs text-zinc-600">
        <span className="truncate">{progress.label}</span>
        <span className="tabular-nums">{percentOf(progress)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
        <div className="h-full rounded-full bg-blue-700 transition-[width]" style={{ width: percentOf(progress) || '5%' }} />
      </div>
    </div>
  )
}
