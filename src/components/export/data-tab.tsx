'use client'

import { useState, type ReactNode } from 'react'
import { Archive } from 'lucide-react'
import { DATASETS, type DatasetKey } from '@/lib/export/datasets'
import { makeBackup } from '@/lib/export/backup'
import type { DateRange } from '@/lib/export/sales'
import { addDays, startOfMonth, todayIST } from '@/lib/utils/dates'
import { backupSource, saveFile } from './browser'
import { ExportButton } from './export-button'
import { DateFields, dateProblem, plainButton, primaryButton, ProgressLine } from './parts'
import { RestorePanel } from './restore-panel'
import { exportGstRegister, exportTally } from './run-export'
import { useTask } from './use-task'

/** Admin > Data & Reports: all downloads, Tally, backup and restore. */
export function DataTab() {
  return (
    <div className="space-y-6">
      <Section title="Download your data" text="Each list as a CSV for Excel, or as a ZIP with everything in it. You can choose dates where that makes sense.">
        <ul className="divide-y divide-zinc-100">
          {(Object.keys(DATASETS) as DatasetKey[]).map((key) => (
            <li key={key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-900">{DATASETS[key].label}</p>
                <p className="text-xs text-zinc-500">{DATASETS[key].description}</p>
              </div>
              <ExportButton dataset={key} className="shrink-0" />
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Tally and GST" text="Your invoices as sales entries for TallyPrime or Tally.ERP 9, with the customers and GST. The ZIP also has the GST sales register and steps for your accountant.">
        <TallyPanel />
      </Section>
      <Section title="Backup" text="One ZIP with all records of the CRM. Passwords are never included. Keep it somewhere safe: it holds all customer details.">
        <BackupPanel />
      </Section>
      <Section title="Put a backup back" text="Use this when records were lost, or after moving to a new Supabase project.">
        <RestorePanel />
      </Section>
    </div>
  )
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5">
      <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
      <p className="mb-4 mt-1 max-w-2xl text-sm text-zinc-500">{text}</p>
      {children}
    </section>
  )
}

/** Last month: what an accountant asks for. */
function lastMonth(): DateRange {
  const to = addDays(startOfMonth(todayIST()), -1)
  return { from: startOfMonth(to), to }
}

function TallyPanel() {
  const [range, setRange] = useState<DateRange>(lastMonth)
  const { progress, busy, run } = useTask()
  const problem = dateProblem(range, true)
  return (
    <div className="max-w-md space-y-3">
      <DateFields range={range} onChange={setRange} disabled={busy} />
      {problem && <p className="text-xs text-red-600">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryButton} disabled={busy || !!problem} onClick={() => void run('Starting', (onProgress) => exportTally(range, onProgress))}>
          Download Tally file
        </button>
        <button type="button" className={plainButton} disabled={busy || !!problem} onClick={() => void run('Starting', (onProgress) => exportGstRegister(range, onProgress))}>
          GST register only (CSV)
        </button>
      </div>
      {progress && <ProgressLine progress={progress} />}
    </div>
  )
}

function BackupPanel() {
  const [photos, setPhotos] = useState(true)
  const { progress, busy, run } = useTask()
  const start = () =>
    run('Starting', async (onProgress) => {
      const { zip, manifest } = await makeBackup(await backupSource(), { photos, onProgress })
      saveFile(zip, `jangid-crm-backup-${todayIST()}.zip`)
      const records = manifest.tables.reduce((sum, table) => sum + table.rows, 0)
      const lost = manifest.photos?.failed.length ?? 0
      return {
        message: `Backup downloaded: ${records.toLocaleString('en-IN')} records${manifest.photos ? ` and ${manifest.photos.files.length.toLocaleString('en-IN')} photos` : ''}`,
        warning: lost > 0 ? `${lost} photos could not be saved. They are listed in the ZIP.` : null,
      }
    })
  return (
    <div className="max-w-md space-y-3">
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input type="checkbox" checked={photos} disabled={busy} onChange={(event) => setPhotos(event.target.checked)} className="h-4 w-4 accent-blue-700" />
        Include all photos (larger file, takes longer)
      </label>
      <button type="button" className={primaryButton} disabled={busy} onClick={() => void start()}>
        <Archive className="h-4 w-4" />
        Download backup
      </button>
      {progress && (
        <div className="space-y-1">
          <ProgressLine progress={progress} />
          <p className="text-xs text-zinc-500">Keep this page open until the download starts.</p>
        </div>
      )}
    </div>
  )
}
