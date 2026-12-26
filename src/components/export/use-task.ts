'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Progress } from '@/lib/export/backup'
import { errorText } from './browser'
import type { ExportResult } from './run-export'

/** Runs one long task at a time, with its progress, and warns before the page is closed. */
export function useTask() {
  const [progress, setProgress] = useState<Progress | null>(null)
  const running = useRef(false)

  const busy = progress !== null
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  const run = useCallback(async (label: string, task: (onProgress: (progress: Progress) => void) => Promise<ExportResult | void>) => {
    if (running.current) return
    running.current = true
    setProgress({ label, part: null })
    try {
      const result = await task(setProgress)
      if (result) toast.success(result.message)
      if (result?.warning) toast.warning(result.warning, { duration: 10_000 })
    } catch (err) {
      toast.error(errorText(err), { duration: 10_000 })
    } finally {
      running.current = false
      setProgress(null)
    }
  }, [])

  return { progress, busy, run }
}

export const percentOf = (progress: Progress): string => (progress.part === null ? '' : `${Math.min(99, Math.round(progress.part * 100))}%`)
