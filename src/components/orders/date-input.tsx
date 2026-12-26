'use client'

// A date typed and shown as dd/mm/yyyy on every phone and computer. The browser's
// own date box follows the language of the device, so it can show mm/dd/yyyy.
// The calendar button still opens the device's own calendar.

import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { inputCls } from '@/components/orders/order-bits'
import { finishDaySlash, formatDaySlash, parseDaySlash, typeDaySlash } from '@/lib/utils/dates'
import { cn } from '@/lib/utils'

interface Props {
  id: string
  /** YYYY-MM-DD, or empty. */
  value: string
  onChange: (value: string) => void
  required?: boolean
}

export function DateInput({ id, value, onChange, required }: Props) {
  const shown = (day: string) => (day ? formatDaySlash(day) : '')
  const [text, setText] = useState(() => shown(value))
  const [known, setKnown] = useState(value)
  const box = useRef<HTMLInputElement>(null)

  // Changed from outside (a restored draft, the calendar): show that date.
  if (value !== known) {
    setKnown(value)
    setText(shown(value))
  }

  // A half-typed or impossible date stops the form instead of being dropped.
  useEffect(() => {
    box.current?.setCustomValidity(text && !parseDaySlash(text) ? 'Write the date as dd/mm/yyyy, for example 05/01/2027' : '')
  }, [text])

  function write(next: string) {
    const day = parseDaySlash(next) ?? ''
    setText(next)
    setKnown(day)
    if (day !== value) onChange(day)
  }

  return (
    <div className="relative">
      <input
        ref={box}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        required={required}
        value={text}
        onChange={(event) => write(typeDaySlash(event.target.value, text))}
        onBlur={() => write(finishDaySlash(text))}
        className={cn(inputCls, 'pr-11')}
      />
      <CalendarDays className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
      {/* The device's own date box, invisible over the calendar icon. */}
      <input
        type="date"
        tabIndex={-1}
        aria-label="Open the calendar"
        value={value}
        onChange={(event) => { onChange(event.target.value) }}
        onClick={(event) => {
          try { event.currentTarget.showPicker() } catch { /* phones open it by themselves */ }
        }}
        className="absolute inset-y-0 right-0 w-10 cursor-pointer opacity-0"
      />
    </div>
  )
}
