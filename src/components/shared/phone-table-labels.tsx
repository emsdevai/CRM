'use client'

// Tables marked class="phone-cards" turn into cards on a phone (see globals.css).
// Each cell then needs to say which column it belongs to; this copies the column
// names from the table's header on to its cells, for every such table on the
// page, and keeps doing so as rows are added. It renders nothing.

import { useEffect } from 'react'

/**
 * Has React taken over this server-rendered element yet? Parts of a page arrive
 * and are picked up by React a little after the rest; an attribute added before
 * that is reported as a mismatch. React marks the elements it owns with a
 * "__react…" property, so cells are only labelled once that is there (with a
 * time limit, in case that detail ever changes).
 */
function ownedByReact(element: Element): boolean {
  return Object.keys(element).some(
    (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactProps$'),
  )
}

/** Returns true when some rows had to be left for a later pass. */
function labelTables(force: boolean): boolean {
  let waiting = false
  document.querySelectorAll<HTMLTableElement>('table.phone-cards').forEach((table) => {
    const headings = Array.from(table.querySelectorAll(':scope > thead > tr:last-child > th')).map(
      (heading) => (heading.textContent ?? '').replace(/\s+/g, ' ').trim(),
    )
    table.querySelectorAll(':scope > tbody > tr').forEach((row) => {
      Array.from(row.children).forEach((cell, index) => {
        if (cell.hasAttribute('colspan')) return
        const label = headings[index] ?? ''
        if (cell.getAttribute('data-label') === label) return
        // React can pause between picking up a row and picking up its cells,
        // so each cell is checked on its own.
        if (!force && !ownedByReact(cell)) {
          waiting = true
          return
        }
        cell.setAttribute('data-label', label)
      })
    })
  })
  return waiting
}

export function PhoneTableLabels() {
  useEffect(() => {
    const giveUpWaitingAt = performance.now() + 4000
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const waiting = labelTables(performance.now() > giveUpWaitingAt)
        if (waiting) {
          clearTimeout(timer)
          timer = setTimeout(schedule, 200)
        }
      })
    }
    schedule()
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
  return null
}
