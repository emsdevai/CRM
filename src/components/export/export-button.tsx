'use client'

import { useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { Calculator, Download, FileArchive, FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
import { useAccess } from '@/components/providers/app-settings'
import { LoadingSpinner } from '@/components/shared/loading-spinner'
import { DATASETS, type DatasetKey } from '@/lib/export/datasets'
import type { DateRange } from '@/lib/export/sales'
import { cn } from '@/lib/utils'
import { DateFields, dateProblem } from './parts'
import { exportCsv, exportTally, exportZip, type ExportResult } from './run-export'
import { percentOf, useTask } from './use-task'

interface ExportButtonProps {
  dataset: DatasetKey
  /** Text on the button; "Export" when left out. */
  label?: string
  className?: string
}

/** Downloads what a page lists. Shown to admins only; the server checks again. */
export function ExportButton({ dataset, label = 'Export', className }: ExportButtonProps) {
  const isAdmin = useAccess().role === 'admin'
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState<DateRange>({})
  const { progress, busy, run } = useTask()
  if (!isAdmin) return null

  const { sheets, dates, hasPhotos, label: title } = DATASETS[dataset]

  const start = (task: (onProgress: Parameters<Parameters<typeof run>[1]>[0]) => Promise<ExportResult>, needsDates = false) => {
    const problem = dates ? dateProblem(range, needsDates) : null
    if (problem) return void toast.error(problem)
    setOpen(false)
    void run('Starting', task)
  }

  const choice = 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-zinc-700 hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none'

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          disabled={busy}
          title={progress?.label}
          className={cn(
            'inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-70',
            className,
          )}
        >
          {busy ? <LoadingSpinner size="sm" /> : <Download className="h-4 w-4" />}
          <span aria-live="polite" className="tabular-nums">{progress ? `Exporting ${percentOf(progress)}` : label}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end" sideOffset={6} collisionPadding={12} aria-label={`Export ${title}`}
          className="z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-zinc-200 bg-white p-2 shadow-xl"
        >
          {dates && (
            <div className="mb-2 border-b border-zinc-100 px-1 pb-3 pt-1">
              <DateFields range={range} onChange={setRange} />
              <p className="mt-1.5 text-xs text-zinc-500">{dates}. Leave empty for everything.</p>
            </div>
          )}
          {sheets.map((sheet) => (
            <button key={sheet.name} type="button" className={choice} onClick={() => start((onProgress) => exportCsv(dataset, sheet.name, range, onProgress))}>
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-zinc-500" />
              {sheets.length > 1 ? `${sheet.label} (CSV)` : 'CSV for Excel'}
            </button>
          ))}
          <button type="button" className={choice} onClick={() => start((onProgress) => exportZip(dataset, range, onProgress))}>
            <FileArchive className="h-4 w-4 shrink-0 text-zinc-500" />
            {hasPhotos ? 'ZIP with photos' : 'ZIP with everything'}
          </button>
          {dataset === 'invoices' && (
            <button type="button" className={choice} onClick={() => start((onProgress) => exportTally(range, onProgress), true)}>
              <Calculator className="h-4 w-4 shrink-0 text-zinc-500" />
              Tally file (choose dates)
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
