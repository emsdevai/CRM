'use client'

import { useEffect, useState } from 'react'
import { ArrowUp, Sparkles } from 'lucide-react'

// The assistant's panel listens for this (see components/chat/chat-widget).
export const ASK_EVENT = 'jb:ask'

const EXAMPLES = [
  'Aaj kaun si delivery deni hai?',
  'Naya lead add karo: Rakesh Jain 98290 12345',
  'Which payments are still pending?',
  'Sharma ji ke liye quotation banao: 2 sofa',
  'Is mahine ki bikri kitni hui?',
]

/**
 * The ask box on the dashboard: type a question or an instruction and the
 * assistant opens with it already sent. Until something is typed, examples
 * type themselves out to show what can be asked.
 */
export function AskBar() {
  const [text, setText] = useState('')
  const [hint, setHint] = useState(EXAMPLES[0])
  const [typing, setTyping] = useState(false)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setTyping(true)
    let example = 0
    let length = 0
    let direction: 1 | -1 = 1
    let timer: ReturnType<typeof setTimeout>

    const step = () => {
      const full = EXAMPLES[example]
      length += direction
      setHint(full.slice(0, length))
      if (direction === 1 && length === full.length) {
        direction = -1
        timer = setTimeout(step, 1900)
      } else if (direction === -1 && length === 0) {
        direction = 1
        example = (example + 1) % EXAMPLES.length
        timer = setTimeout(step, 350)
      } else {
        timer = setTimeout(step, direction === 1 ? 42 : 16)
      }
    }
    setHint('')
    timer = setTimeout(step, 600)
    return () => clearTimeout(timer)
  }, [])

  function ask(question: string) {
    const trimmed = question.trim()
    if (!trimmed) return
    window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: trimmed }))
    setText('')
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        ask(text)
      }}
      className="group relative flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.08] py-1.5 pl-3.5 pr-1.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.1)] backdrop-blur-md transition-colors focus-within:border-gold-300/60 focus-within:bg-white/[0.13]"
    >
      <Sparkles className="twinkle h-4 w-4 flex-none text-gold-300" aria-hidden="true" />
      <div className="relative min-w-0 flex-1">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Ask the assistant"
          className="relative z-10 w-full bg-transparent py-2 text-[15px] text-white outline-none placeholder:text-transparent"
          placeholder="Ask the assistant"
          enterKeyHint="send"
        />
        {/* The examples, typed out behind the empty field. */}
        {text === '' && (
          <span
            className="pointer-events-none absolute inset-y-0 left-0 flex max-w-full items-center truncate text-[15px] text-orange-50/55"
            aria-hidden="true"
          >
            {hint}
            {typing && <span className="blink ml-px inline-block h-4 w-px bg-gold-300" />}
          </span>
        )}
      </div>
      <button
        type="submit"
        aria-label="Ask"
        disabled={text.trim() === ''}
        className="btn-brass flex h-9 w-9 flex-none items-center justify-center rounded-xl transition-opacity disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-200"
      >
        <ArrowUp className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  )
}
