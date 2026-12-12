'use client'

// "Speak or type, and the form fills itself." The salesperson describes the
// customer in their own words (English, Hindi or a mix); the details are picked
// out and placed in the form for them to check. Nothing is saved from here.

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Mic, Sparkles, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { LEAD_DRAFT_MAX_INPUT, type LeadDraft } from '@/lib/ai/lead-draft'

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: any) => void) | null
  onerror: ((event: any) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

const LANGUAGES = [
  { code: 'hi-IN', label: 'हिन्दी' },
  { code: 'en-IN', label: 'English' },
] as const

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null
  const w = window as any
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function LeadVoiceFill({ onFill }: { onFill: (draft: LeadDraft) => void }) {
  const [text, setText] = useState('')
  const [interim, setInterim] = useState('')
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]['code']>('hi-IN')
  const [listening, setListening] = useState(false)
  const [busy, setBusy] = useState(false)
  const [canListen, setCanListen] = useState(false)
  const recognitionRef = useRef<Recognition | null>(null)

  useEffect(() => {
    setCanListen(recognitionClass() !== null)
    return () => recognitionRef.current?.stop()
  }, [])

  function startListening() {
    const Recognizer = recognitionClass()
    if (!Recognizer) return
    const recognition = new Recognizer()
    recognition.lang = language
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      let heard = ''
      let partial = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) heard += result[0].transcript
        else partial += result[0].transcript
      }
      if (heard) setText((current) => `${current} ${heard}`.trim().slice(0, LEAD_DRAFT_MAX_INPUT))
      setInterim(partial)
    }
    recognition.onerror = (event) => {
      if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
        toast.error('Microphone access was refused. Allow it in the browser, or type instead.')
      } else if (event?.error && event.error !== 'no-speech' && event.error !== 'aborted') {
        toast.error('Could not hear that. Please try again, or type instead.')
      }
    }
    recognition.onend = () => {
      setListening(false)
      setInterim('')
      recognitionRef.current = null
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }

  async function fill() {
    const said = text.trim()
    if (said.length < 3) {
      toast.error('Say or type a little about the customer first.')
      return
    }
    recognitionRef.current?.stop()
    setBusy(true)
    try {
      const response = await fetch('/api/ai/lead-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: said }),
      })
      const body = (await response.json().catch(() => null)) as { draft?: LeadDraft; error?: string } | null
      if (!response.ok || !body?.draft) {
        toast.error(body?.error ?? 'Could not read that just now. Please try again.')
        return
      }
      onFill(body.draft)
      const filled = Object.keys(body.draft).length
      toast.success(`Filled ${filled} field${filled === 1 ? '' : 's'} — please check them before saving.`)
    } catch {
      toast.error('No connection. Please try again, or fill the form by hand.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-blue-900">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          Speak or type — the form fills itself
        </p>
        {canListen && (
          <div className="inline-flex rounded-lg border border-blue-200 bg-white p-0.5" role="group" aria-label="Language to listen in">
            {LANGUAGES.map((item) => (
              <button
                key={item.code}
                type="button"
                disabled={listening}
                onClick={() => setLanguage(item.code)}
                aria-pressed={language === item.code}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60',
                  language === item.code ? 'bg-blue-700 text-white' : 'text-zinc-600 hover:text-zinc-900',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <textarea
        value={interim ? `${text} ${interim}`.trim() : text}
        onChange={(event) => setText(event.target.value.slice(0, LEAD_DRAFT_MAX_INPUT))}
        readOnly={listening}
        rows={3}
        placeholder="e.g. Ramesh ji, Hiran Magri se, L-shape sofa chahiye, budget 50 hazaar, number 98290 12345"
        aria-label="Describe the customer"
        className="mt-3 w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canListen && (
          <button
            type="button"
            onClick={listening ? () => recognitionRef.current?.stop() : startListening}
            disabled={busy}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50',
              listening
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-50',
            )}
          >
            {listening ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
            {listening ? 'Stop' : 'Speak'}
          </button>
        )}
        <button
          type="button"
          onClick={fill}
          disabled={busy || text.trim().length < 3}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {busy ? 'Reading…' : 'Fill the form'}
        </button>
        {listening && <span className="text-xs text-red-700" role="status">Listening…</span>}
        {!canListen && (
          <span className="text-xs text-zinc-500">
            This browser cannot listen — use the microphone key on the phone keyboard, or type.
          </span>
        )}
      </div>
    </div>
  )
}
