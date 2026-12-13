'use client'

import { useEffect } from 'react'

/**
 * The script side of the home page's motion (the rest is CSS in app/home.css).
 * It renders nothing. Once mounted it:
 *  - marks [data-reveal] blocks with data-in the first time they are scrolled to;
 *  - writes the pointer's position to CSS variables: --px/--py (-1 to 1) on
 *    [data-pointer] areas, --sx/--sy on the tiles of a [data-spot-group], and
 *    --mx/--my on [data-magnetic] buttons.
 * Positions go straight to style, at most once a frame, so nothing re-renders.
 */
export function HomeMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.hm')
    if (!root) return

    // ── Reveal on first sight ────────────────────────────────
    const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'))
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          ;(entry.target as HTMLElement).dataset.in = ''
          observer.unobserve(entry.target)
        }
      },
      { threshold: 0.18, rootMargin: '0px 0px -6% 0px' },
    )
    targets.forEach((node) => observer.observe(node))

    // ── Pointer ──────────────────────────────────────────────
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    if (still || !fine) return () => observer.disconnect()

    const areas = Array.from(root.querySelectorAll<HTMLElement>('[data-pointer]'))
    const groups = Array.from(root.querySelectorAll<HTMLElement>('[data-spot-group]'))
    const magnets = Array.from(root.querySelectorAll<HTMLElement>('[data-magnetic]'))

    let frame = 0
    let x = 0
    let y = 0

    const apply = () => {
      frame = 0
      for (const area of areas) {
        const box = area.getBoundingClientRect()
        if (box.bottom < 0 || box.top > window.innerHeight) continue
        const px = ((x - box.left) / box.width) * 2 - 1
        const py = ((y - box.top) / box.height) * 2 - 1
        area.style.setProperty('--px', Math.max(-1, Math.min(1, px)).toFixed(3))
        area.style.setProperty('--py', Math.max(-1, Math.min(1, py)).toFixed(3))
      }
      for (const group of groups) {
        const box = group.getBoundingClientRect()
        if (y < box.top - 200 || y > box.bottom + 200) continue
        for (const tile of Array.from(group.children) as HTMLElement[]) {
          const t = tile.getBoundingClientRect()
          tile.style.setProperty('--sx', `${x - t.left}px`)
          tile.style.setProperty('--sy', `${y - t.top}px`)
        }
      }
      for (const magnet of magnets) {
        const box = magnet.getBoundingClientRect()
        const dx = x - (box.left + box.width / 2)
        const dy = y - (box.top + box.height / 2)
        const reach = Math.max(box.width, box.height) * 0.9
        if (Math.hypot(dx, dy) < reach) {
          magnet.style.setProperty('--mx', `${(dx * 0.22).toFixed(1)}px`)
          magnet.style.setProperty('--my', `${(dy * 0.3).toFixed(1)}px`)
        } else {
          magnet.style.removeProperty('--mx')
          magnet.style.removeProperty('--my')
        }
      }
    }

    const onMove = (event: PointerEvent) => {
      x = event.clientX
      y = event.clientY
      if (!frame) frame = requestAnimationFrame(apply)
    }
    window.addEventListener('pointermove', onMove, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(frame)
    }
  }, [])

  return null
}
