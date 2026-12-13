'use client'

import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'

/** Sample exchanges, to show the kind of thing the assistant is asked. */
const TALKS: { ask: string; reply: string[] }[] = [
  {
    ask: 'Which deliveries are due this week?',
    reply: ['3 deliveries are due this week.', 'Two are today, one is on Friday.', 'One is running late — shall I open it?'],
  },
  {
    ask: 'आज कितनी बिक्री हुई?',
    reply: ['आज 4 इनवॉइस बने हैं।', 'सबसे बड़ा ऑर्डर एक डाइनिंग सेट का है।'],
  },
  {
    ask: 'Make a quotation for a 3-seater sofa',
    reply: ['Done — saved as a draft.', 'Say “send it” and I will open WhatsApp with the message typed.'],
  },
]

type Phase = 'typing' | 'thinking' | 'answer'

/**
 * A small conversation that plays itself: the question is typed, the assistant
 * thinks, the answer arrives line by line, then the next one starts.
 * With reduced motion the first exchange is simply shown.
 */
export function AskDemo() {
  const [talk, setTalk] = useState(0)
  const [typed, setTyped] = useState(TALKS[0].ask.length)
  const [phase, setPhase] = useState<Phase>('answer')
  const [lines, setLines] = useState(TALKS[0].reply.length)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms)
      })

    // Only play while it can be seen.
    let seen = false
    let wake: (() => void) | null = null
    const observer = new IntersectionObserver((entries) => {
      seen = entries.some((entry) => entry.isIntersecting)
      if (seen && wake) {
        wake()
        wake = null
      }
    })
    if (box.current) observer.observe(box.current)
    const visible = () =>
      seen
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            wake = resolve
          })

    const play = async () => {
      let index = 0
      while (!stopped) {
        await visible()
        if (stopped) return
        const { ask, reply } = TALKS[index]
        const letters = Array.from(ask)
        setTalk(index)
        setLines(0)
        setTyped(0)
        setPhase('typing')
        for (let n = 1; n <= letters.length && !stopped; n++) {
          await wait(34 + Math.random() * 40)
          setTyped(n)
        }
        await wait(350)
        setPhase('thinking')
        await wait(1100)
        setPhase('answer')
        for (let n = 1; n <= reply.length && !stopped; n++) {
          setLines(n)
          await wait(750)
        }
        await wait(2600)
        index = (index + 1) % TALKS.length
      }
    }
    play()

    return () => {
      stopped = true
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [])

  const { ask, reply } = TALKS[talk]
  const letters = Array.from(ask)

  return (
    <div ref={box} className="hm-panel flex min-h-[15.5rem] flex-col gap-3 p-4" aria-label="A sample conversation with the assistant">
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-[#e0bf5c] px-3.5 py-2 text-sm font-medium text-[#1d0d06]">
          {letters.slice(0, typed).join('')}
          {phase === 'typing' && <span className="hm-caret !bg-[#1d0d06]" aria-hidden="true" />}
        </p>
      </div>

      {phase === 'thinking' && (
        <div className="hm-bubble flex items-center gap-2 self-start rounded-2xl rounded-bl-md bg-white/[0.08] px-3.5 py-3">
          <Sparkles className="h-3.5 w-3.5 text-[#f5e3a6]" aria-hidden="true" />
          <span className="hm-typing flex gap-1" aria-label="Thinking">
            <i style={{ '--i': 0 } as React.CSSProperties} />
            <i style={{ '--i': 1 } as React.CSSProperties} />
            <i style={{ '--i': 2 } as React.CSSProperties} />
          </span>
        </div>
      )}

      {phase === 'answer' &&
        reply.slice(0, lines).map((line) => (
          <p
            key={`${talk}-${line}`}
            className="hm-bubble max-w-[88%] self-start rounded-2xl rounded-bl-md bg-white/[0.08] px-3.5 py-2 text-sm leading-relaxed text-orange-50/90"
          >
            {line}
          </p>
        ))}

      <p className="mt-auto pt-1 text-[11px] text-orange-50/40">Sample conversation — the assistant answers from your own data.</p>
    </div>
  )
}
