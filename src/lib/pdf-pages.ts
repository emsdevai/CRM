// =============================================================================
// Where to cut a long document into A4 pages.
//
// The quotation is drawn once as one tall picture and then cut into pages. A cut
// must not go through a table row, the totals or the footer, so the document
// reports those as "blocks" and each cut is moved up to the top of any block it
// would otherwise slice through. (Import-free, so it can be unit tested.)
// =============================================================================

export interface Block {
  top: number
  bottom: number
}

/**
 * Returns the cut positions, starting with 0 and ending with `total`.
 * `firstPage` / `otherPages` are how much fits on the first and on later pages
 * (later pages are a little shorter: they get a top margin).
 */
export function planPageBreaks(
  total: number,
  firstPage: number,
  otherPages: number,
  blocks: Block[],
): number[] {
  const cuts = [0]
  if (!(total > 0) || !(firstPage > 0) || !(otherPages > 0)) return [0, Math.max(0, total || 0)]

  const tolerance = 2 // a hair over one page still counts as one page
  let start = 0
  for (let guard = 0; guard < 200; guard++) {
    const capacity = cuts.length === 1 ? firstPage : otherPages
    if (total - start <= capacity + tolerance) break

    const limit = start + capacity
    let cut = limit
    for (const block of blocks) {
      // A block that straddles the limit moves the cut to its top…
      if (block.top < limit && block.bottom > limit && block.top < cut) cut = block.top
    }
    // …unless that would leave the page nearly empty (a block taller than a page).
    if (cut - start < capacity * 0.25) cut = limit

    cuts.push(cut)
    start = cut
  }
  cuts.push(total)
  return cuts
}

/** A file name that is safe on every phone and desktop: "Quotation-57-26-27-Cadila.pdf". */
export function pdfFileName(kind: string, number: string, customer?: string | null): string {
  const part = (value: string) =>
    value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return [part(kind), part(number), part(customer ?? '')].filter(Boolean).join('-') + '.pdf'
}
