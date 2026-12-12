'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ASK_EVENT } from '@/components/dashboard/ask-bar'
import { ArrowUp, Loader2, RotateCcw, Sparkles, Square, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MessageText } from '@/components/chat/message-text'

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** Set when the turn failed; shown instead of (or after) the content. */
  error?: string
}

type ServerEvent =
  | { type: 'text'; delta: string }
  | { type: 'status'; label: string }
  | { type: 'error'; message: string }
  | { type: 'done' }

// Starters in the languages the team actually uses — tapping one sends it.
const SUGGESTIONS = [
  'What deliveries are due this week?',
  'आज कौन सी डिलीवरी देनी है?',
  'Naya lead add karo: Rakesh Jain 9829012345, sofa chahiye',
  'Kis kis ka payment pending hai?',
  'Meri kitni chhutti bachi hai?',
  'Which items are low on stock?',
]

const MAX_INPUT_CHARS = 2000
const GENERIC_ERROR = 'Something went wrong. Please try again.'

let idCounter = 0
const nextId = () => `m${Date.now().toString(36)}${(idCounter++).toString(36)}`

export function ChatWidget({ userName }: { userName?: string | null }) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  // Stick to the bottom while streaming unless the user has scrolled up to read.
  const pinnedRef = useRef(true)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    const el = scrollRef.current
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight
  }, [messages, status, open])

  // Stop any in-flight answer if the shell unmounts (sign-out, hard navigation).
  useEffect(() => () => abortRef.current?.abort(), [])

  const close = useCallback(() => {
    setOpen(false)
    launcherRef.current?.focus()
  }, [])

  const patchLast = useCallback((patch: (message: ChatMessage) => ChatMessage) => {
    setMessages((current) => {
      if (current.length === 0) return current
      const next = current.slice()
      next[next.length - 1] = patch(next[next.length - 1])
      return next
    })
  }, [])

  const send = useCallback(
    async (rawText: string) => {
      const text = rawText.trim().slice(0, MAX_INPUT_CHARS)
      if (!text || busy) return

      const history = [...messages, { id: nextId(), role: 'user' as const, content: text }]
      setMessages([...history, { id: nextId(), role: 'assistant', content: '' }])
      setInput('')
      setBusy(true)
      setStatus(null)
      pinnedRef.current = true

      const controller = new AbortController()
      abortRef.current = controller

      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            // Failed or empty turns are not worth sending back as context
            messages: history
              .filter((message) => message.content.trim() !== '' && !message.error)
              .map(({ role, content }) => ({ role, content })),
          }),
        })

        if (!response.ok || !response.body) {
          let message = GENERIC_ERROR
          try {
            const data: unknown = await response.json()
            if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
              message = data.error
            }
          } catch {
            /* non-JSON error body */
          }
          patchLast((last) => ({ ...last, error: message }))
          return
        }

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let finished = false

        const handle = (line: string) => {
          if (!line.trim()) return
          let event: ServerEvent
          try {
            event = JSON.parse(line) as ServerEvent
          } catch {
            return // ignore a malformed line rather than break the answer
          }
          if (event.type === 'text') {
            setStatus(null)
            patchLast((last) => ({ ...last, content: last.content + event.delta }))
          } else if (event.type === 'status') {
            setStatus(event.label)
          } else if (event.type === 'error') {
            finished = true
            patchLast((last) => ({ ...last, error: event.message }))
          } else if (event.type === 'done') {
            finished = true
          }
        }

        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          lines.forEach(handle)
        }
        handle(buffer + decoder.decode())

        if (!finished) {
          // The connection ended without a "done" — usually a server timeout.
          patchLast((last) => ({
            ...last,
            error: last.content ? 'The answer was interrupted. Please ask again.' : GENERIC_ERROR,
          }))
        }
      } catch (error) {
        if (controller.signal.aborted) {
          patchLast((last) => (last.content ? last : { ...last, content: 'Stopped.' }))
        } else {
          console.error('[assistant] request failed', error)
          patchLast((last) => ({ ...last, error: 'Could not reach the assistant. Check your connection and try again.' }))
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null
        setBusy(false)
        setStatus(null)
      }
    },
    [busy, messages, patchLast],
  )

  function stop() {
    abortRef.current?.abort()
  }

  function reset() {
    abortRef.current?.abort()
    setMessages([])
    setInput('')
    setStatus(null)
    inputRef.current?.focus()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // isComposing: Enter confirms a word while typing Hindi with an input method — don't send then.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send(input)
    }
  }

  // A question typed into the dashboard's ask box opens the panel and is sent.
  useEffect(() => {
    const onAsk = (event: Event) => {
      const text = (event as CustomEvent<unknown>).detail
      if (typeof text !== 'string' || !text.trim()) return
      setOpen(true)
      void send(text)
    }
    window.addEventListener(ASK_EVENT, onAsk)
    return () => window.removeEventListener(ASK_EVENT, onAsk)
  }, [send])

  const firstName = userName?.trim().split(/\s+/)[0]
  const lastMessage = messages[messages.length - 1]
  const waitingForFirstToken = busy && lastMessage?.role === 'assistant' && lastMessage.content === ''

  return (
    <>
      {/* ── Launcher ─────────────────────────────────────────────────────── */}
      <button
        ref={launcherRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open the AI assistant"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full pl-3.5 pr-4 h-12',
          'walnut halo text-white shadow-[var(--shadow-float)]',
          'hover:brightness-125 hover:-translate-y-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-gold-400',
          'print:hidden',
          open && 'pointer-events-none scale-90 opacity-0',
        )}
      >
        <Sparkles className="twinkle w-4 h-4 text-gold-300" aria-hidden="true" />
        <span className="text-sm font-semibold">Ask AI</span>
      </button>

      {/* ── Panel ────────────────────────────────────────────────────────── */}
      {open && (
        <div
          role="dialog"
          aria-label="AI assistant"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }}
          className={cn(
            'fixed z-50 flex flex-col bg-white print:hidden',
            // phone: full screen · larger screens: docked card
            'inset-0 sm:inset-auto sm:bottom-5 sm:right-5 sm:w-[26rem] sm:h-[min(42rem,calc(100dvh-2.5rem))]',
            'sm:rounded-2xl sm:border sm:border-zinc-200 sm:shadow-2xl overflow-hidden',
          )}
        >
          <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-100 bg-zinc-50/70">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="walnut flex h-8 w-8 flex-none items-center justify-center rounded-full text-gold-300">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-900 leading-tight">Jangid Assistant</h2>
                <p className="text-xs text-zinc-500 truncate">हिंदी · English · अपनी भाषा में पूछें</p>
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={reset}
                  className="p-2 rounded-lg text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 transition-colors"
                  aria-label="Start a new chat"
                  title="New chat"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 transition-colors"
                aria-label="Close assistant"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div
            ref={scrollRef}
            onScroll={(e) => {
              const el = e.currentTarget
              pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
            }}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
            aria-live="polite"
            aria-busy={busy}
          >
            {messages.length === 0 ? (
              <div className="pt-2">
                <p className="text-base font-semibold text-zinc-900">
                  {firstName ? `Namaste, ${firstName}` : 'Namaste'} 🙏
                </p>
                <p className="mt-1 text-sm text-zinc-600">
                  Ask about your data, or tell me what to enter — a lead, a quotation, a payment,
                  a leave — in Hindi, English, or however you speak.
                </p>
                <div className="mt-4 flex flex-col items-start gap-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="max-w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left text-sm text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 transition-colors"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <p className="mt-5 text-xs text-zinc-400">
                  It makes entries with your own permissions. It cannot delete anything.
                </p>
              </div>
            ) : (
              messages.map((message, index) => {
                const isLast = index === messages.length - 1
                if (message.role === 'user') {
                  return (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-zinc-900 px-3.5 py-2 text-sm text-white whitespace-pre-wrap break-words">
                        {message.content}
                      </div>
                    </div>
                  )
                }
                return (
                  <div key={message.id} className="flex justify-start">
                    <div className="max-w-[92%] space-y-2">
                      {message.content && (
                        <div className="rounded-2xl rounded-bl-md bg-zinc-100 px-3.5 py-2.5 text-zinc-900">
                          <MessageText text={message.content} onNavigate={close} />
                        </div>
                      )}
                      {isLast && busy && (waitingForFirstToken || status) && (
                        <div className="flex items-center gap-2 px-1 text-xs text-zinc-500">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          {status ?? 'Thinking'}…
                        </div>
                      )}
                      {message.error && (
                        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                          {message.error}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void send(input)
            }}
            className="border-t border-zinc-100 p-3"
          >
            <div className="flex items-end gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 focus-within:border-zinc-400 focus-within:ring-2 focus-within:ring-zinc-900/10">
              <label htmlFor="assistant-input" className="sr-only">
                Ask the assistant
              </label>
              <textarea
                id="assistant-input"
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={MAX_INPUT_CHARS}
                placeholder="Ask anything… / कुछ भी पूछें…"
                className="flex-1 resize-none bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 outline-none max-h-32 min-h-[1.5rem] [field-sizing:content]"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={stop}
                  className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-zinc-200 text-zinc-700 hover:bg-zinc-300 transition-colors"
                  aria-label="Stop answering"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={input.trim() === ''}
                  className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 transition-colors disabled:bg-zinc-200 disabled:text-zinc-400"
                  aria-label="Send"
                >
                  <ArrowUp className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </>
  )
}
