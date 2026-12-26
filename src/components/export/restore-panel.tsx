'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Upload } from 'lucide-react'
import { finishRestore } from '@/lib/actions/backup'
import { openBackup, type OpenBackup } from '@/lib/export/backup'
import type { RestoreMode } from '@/lib/export/restore'
import { runRestore, type RestoreReport } from '@/lib/export/restore-run'
import { TABLES } from '@/lib/export/tables'
import { formatDateTime } from '@/lib/utils'
import { restoreTarget } from './browser'
import { plainButton, primaryButton, ProgressLine } from './parts'
import { useTask } from './use-task'

/** Choose a backup ZIP, see what is in it, put it back, read what happened. */
export function RestorePanel() {
  const input = useRef<HTMLInputElement>(null)
  const { progress, busy, run } = useTask()
  const [backup, setBackup] = useState<OpenBackup | null>(null)
  const [mode, setMode] = useState<RestoreMode>('missing')
  const [photos, setPhotos] = useState(true)
  const [word, setWord] = useState('')
  const [report, setReport] = useState<RestoreReport | null>(null)

  const choose = (file: File) =>
    run('Checking the backup', async (onProgress) => {
      setBackup(null)
      setReport(null)
      setWord('')
      setBackup(await openBackup(file, onProgress))
    })

  const start = (from: OpenBackup) =>
    run('Starting', async (onProgress) => {
      setReport(null)
      const result = await runRestore(from, await restoreTarget(word.trim()), { mode, photos, onProgress })
      setReport(result)
      setWord('')
      const { error } = await finishRestore()
      if (error) toast.error(error)
      return { message: 'The backup was put back', warning: null }
    })

  const manifest = backup?.manifest
  const photoCount = manifest?.photos?.files.length ?? 0
  const ready = mode === 'missing' || word.trim() === 'RESTORE'

  return (
    <div className="space-y-4">
      <input
        ref={input} type="file" accept=".zip,application/zip" className="hidden" aria-label="Backup ZIP"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void choose(file)
        }}
      />
      <button type="button" className={plainButton} disabled={busy} onClick={() => input.current?.click()}>
        <Upload className="h-4 w-4" />
        {backup ? 'Choose another backup' : 'Choose backup ZIP'}
      </button>

      {backup && manifest && (
        <div className="space-y-4 rounded-lg border border-zinc-200 p-4">
          <div>
            <p className="text-sm font-medium text-zinc-900">Backup of {formatDateTime(manifest.createdAt)}</p>
            <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm text-zinc-600 sm:grid-cols-2">
              {manifest.tables.filter((table) => table.rows > 0).map((table) => (
                <li key={table.name} className="flex justify-between gap-3">
                  <span>{TABLES[table.name].label}</span>
                  <span className="tabular-nums text-zinc-900">{table.rows.toLocaleString('en-IN')}</span>
                </li>
              ))}
              <li className="flex justify-between gap-3">
                <span>Photos</span>
                <span className="tabular-nums text-zinc-900">{manifest.photos ? photoCount.toLocaleString('en-IN') : 'not included'}</span>
              </li>
            </ul>
          </div>

          <fieldset disabled={busy} className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-zinc-900">How should it be put back?</legend>
            <ModeChoice
              checked={mode === 'missing'} onChange={() => setMode('missing')} title="Add only what is missing"
              text="Records that are here now stay exactly as they are."
            />
            <ModeChoice
              checked={mode === 'replace'} onChange={() => setMode('replace')} title="Also put back changed records"
              text="Records changed since the backup go back to how they were, including stock, prices, settings and people's roles. Use this for a new, empty system."
            />
          </fieldset>

          {photoCount > 0 && (
            <label className="flex items-center gap-2 text-sm text-zinc-700">
              <input type="checkbox" checked={photos} disabled={busy} onChange={(event) => setPhotos(event.target.checked)} className="h-4 w-4 accent-blue-700" />
              Also put back photos that are missing
            </label>
          )}
          {mode === 'replace' && (
            <label className="block text-sm text-zinc-700">
              Changes made after the backup will be lost. Type RESTORE to confirm.
              <input
                value={word} disabled={busy} onChange={(event) => setWord(event.target.value)} autoComplete="off" autoCapitalize="characters"
                className="mt-1 block w-full max-w-60 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-blue-700 focus:outline-none"
              />
            </label>
          )}
          <p className="text-xs text-zinc-500">
            Nothing is deleted. People who cannot sign in here yet get a sign-in with their email; an admin has to set their password in Supabase.
          </p>
          <button type="button" className={primaryButton} disabled={busy || !ready} onClick={() => void start(backup)}>Put the backup back</button>
        </div>
      )}

      {progress && (
        <div className="space-y-1">
          <ProgressLine progress={progress} />
          <p className="text-xs text-zinc-500">Keep this page open. If it stops halfway, choose the same file and start again: it carries on.</p>
        </div>
      )}
      {report && !busy && <Report report={report} />}
    </div>
  )
}

function ModeChoice({ checked, onChange, title, text }: { checked: boolean; onChange: () => void; title: string; text: string }) {
  return (
    <label className="flex cursor-pointer gap-2.5 rounded-lg border border-zinc-200 p-3 has-[:checked]:border-blue-700">
      <input type="radio" name="restore-mode" checked={checked} onChange={onChange} className="mt-0.5 h-4 w-4 accent-blue-700" />
      <span>
        <span className="block text-sm font-medium text-zinc-900">{title}</span>
        <span className="block text-xs text-zinc-500">{text}</span>
      </span>
    </label>
  )
}

const MAX_SHOWN = 200

function Report({ report }: { report: RestoreReport }) {
  const lines = [
    ...report.tables.map((table) => ({ label: table.label, added: table.added, changed: table.changed, kept: table.kept, problems: table.problems })),
    { label: 'Photos', added: report.photos.added, changed: 0, kept: report.photos.kept, problems: report.photos.problems },
  ]
  const problems = lines.flatMap((line) => line.problems.map((problem) => `${line.label}: ${problem.name}: ${problem.reason}`))
  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 p-4 text-sm" role="status">
      <p className="font-medium text-zinc-900">What was put back</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-xs text-zinc-500">
            <tr><th className="py-1 font-medium">Records</th><th className="px-2 text-right font-medium">Added</th><th className="px-2 text-right font-medium">Changed back</th><th className="pl-2 text-right font-medium">Left as they were</th></tr>
          </thead>
          <tbody className="tabular-nums text-zinc-700">
            {lines.map((line) => (
              <tr key={line.label} className="border-t border-zinc-100">
                <td className="py-1">{line.label}</td><td className="px-2 text-right">{line.added}</td><td className="px-2 text-right">{line.changed}</td><td className="pl-2 text-right">{line.kept}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.keptOwnSetup && (
        <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
          This looks like a new system: its own roles, settings or lists were kept. To bring those over too, start again with &quot;Also put back changed records&quot;.
        </p>
      )}
      {problems.length > 0 && (
        <div>
          <p className="font-medium text-red-700">{problems.length} could not be put back</p>
          <ul className="mt-1 max-h-60 list-disc space-y-0.5 overflow-y-auto break-words pl-5 text-zinc-600">
            {problems.slice(0, MAX_SHOWN).map((problem, index) => <li key={index}>{problem}</li>)}
          </ul>
          {problems.length > MAX_SHOWN && <p className="mt-1 text-xs text-zinc-500">Only the first {MAX_SHOWN} are shown.</p>}
        </div>
      )}
    </div>
  )
}
