'use client'

import { useRef, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A block with a pool of light that follows the pointer across it.
 * The light is a layer of its own (.spotlight-glow in globals.css); the
 * position is written straight to CSS variables, so moving costs no re-render.
 */
export function Spotlight({
  children,
  className,
  color,
  size,
}: {
  children: ReactNode
  className?: string
  /** Colour of the light, e.g. "rgb(224 191 92 / 0.2)". */
  color?: string
  size?: string
}) {
  const ref = useRef<HTMLDivElement>(null)

  return (
    <div
      ref={ref}
      className={cn('spotlight', className)}
      style={{ '--spot-color': color, '--spot-size': size } as CSSProperties}
      onPointerMove={(event) => {
        const node = ref.current
        if (!node) return
        const box = node.getBoundingClientRect()
        node.style.setProperty('--sx', `${event.clientX - box.left}px`)
        node.style.setProperty('--sy', `${event.clientY - box.top}px`)
      }}
    >
      <div className="spotlight-glow" aria-hidden="true" />
      {children}
    </div>
  )
}
