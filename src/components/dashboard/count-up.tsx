'use client'

import { useEffect, useRef, useState } from 'react'

type Format = 'currency' | 'number' | 'percent'

function show(value: number, format: Format): string {
  if (format === 'currency') {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value)
  }
  if (format === 'percent') return `${(Math.round(value * 10) / 10).toLocaleString('en-IN')}%`
  return Math.round(value).toLocaleString('en-IN')
}

/**
 * A figure that counts up to its value the first time it is seen.
 * The server sends the final figure, so it reads correctly without script,
 * and people who asked for less motion get it as it is.
 */
export function CountUp({
  value,
  format = 'number',
  duration = 1200,
  className,
}: {
  value: number
  format?: Format
  duration?: number
  className?: string
}) {
  const [shown, setShown] = useState(value)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const node = ref.current
    if (!node || value === 0) {
      setShown(value)
      return
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value)
      return
    }

    let frame = 0
    let started = false
    const run = () => {
      if (started) return
      started = true
      const from = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - from) / duration)
        const eased = 1 - Math.pow(1 - t, 4)
        setShown(value * eased)
        if (t < 1) frame = requestAnimationFrame(tick)
      }
      setShown(0)
      frame = requestAnimationFrame(tick)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          run()
          observer.disconnect()
        }
      },
      { threshold: 0.2 },
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [value, duration])

  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {show(shown, format)}
    </span>
  )
}
