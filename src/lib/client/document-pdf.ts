// =============================================================================
// Makes a real PDF file of a printable document (the quotation) in the browser,
// so it can be sent as an attachment — on WhatsApp the customer gets the file
// itself and needs no link or sign-in.
//
// The document page is loaded in a hidden frame, drawn to a picture, cut into A4
// pages (never through a row, the totals or the footer) and written to a PDF.
// The libraries are loaded only when a PDF is actually asked for.
// =============================================================================

import { planPageBreaks, type Block } from '@/lib/pdf-pages'

const A4_WIDTH_MM = 210
const A4_HEIGHT_MM = 297
const TOP_MARGIN_MM = 7 // on pages after the first, as in the print layout
const MAX_CANVAS_AREA = 15_000_000 // iPhones refuse canvases much larger than this

function waitFor<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))])
}

function loadFrame(url: string): Promise<HTMLIFrameElement> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    // Off-screen but laid out at full size: the document keeps its A4 layout.
    frame.style.cssText =
      'position:fixed;left:-12000px;top:0;width:1000px;height:1500px;border:0;opacity:0;pointer-events:none;'
    const timer = setTimeout(() => {
      frame.remove()
      reject(new Error('The document took too long to load.'))
    }, 30000)
    frame.onload = () => {
      clearTimeout(timer)
      resolve(frame)
    }
    frame.onerror = () => {
      clearTimeout(timer)
      frame.remove()
      reject(new Error('The document could not be loaded.'))
    }
    frame.src = url
    document.body.appendChild(frame)
  })
}

/**
 * `documentUrl` must be a page of this app that contains a `.sheet` element
 * (see lib/documents/quotation-html). `fileName` may be worked out from the
 * document's own title. Rejects with a readable message.
 */
export async function buildDocumentPdf(
  documentUrl: string,
  fileName: string | ((documentTitle: string) => string),
): Promise<File> {
  const frame = await loadFrame(documentUrl)
  try {
    const doc = frame.contentDocument
    const sheet = doc?.querySelector<HTMLElement>('.sheet')
    if (!doc || !sheet) throw new Error('The document could not be opened. Please reload the page and try again.')

    // Fonts and photos must be in before the picture is taken.
    await waitFor(doc.fonts.ready, 8000)
    const images = Array.from(doc.images)
    await waitFor(
      Promise.all(
        images.map((image) =>
          image.complete
            ? null
            : new Promise<void>((resolve) => {
                image.addEventListener('load', () => resolve(), { once: true })
                image.addEventListener('error', () => resolve(), { once: true })
              }),
        ),
      ),
      10000,
    )
    // A photo whose small copy failed is swapped for the original by the page; give it a moment.
    if (images.some((image) => image.complete && image.naturalWidth === 0)) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }

    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')])

    const box = sheet.getBoundingClientRect()
    const scale = Math.min(2, Math.sqrt(MAX_CANVAS_AREA / (box.width * box.height)))
    const canvas = await html2canvas(sheet, {
      scale,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
    })

    // Everything below is in CSS pixels of the sheet; `pxPerMm` converts to paper.
    const pxPerMm = box.width / A4_WIDTH_MM
    const relative = (element: Element): Block => {
      const rect = element.getBoundingClientRect()
      return { top: rect.top - box.top, bottom: rect.bottom - box.top }
    }
    const blocks = Array.from(doc.querySelectorAll('table.items tr, table.totals, .tail')).map(relative)
    const cuts = planPageBreaks(
      box.height,
      A4_HEIGHT_MM * pxPerMm,
      (A4_HEIGHT_MM - TOP_MARGIN_MM) * pxPerMm,
      blocks,
    )

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true })
    const ratio = canvas.width / box.width // canvas pixels per CSS pixel

    for (let page = 0; page < cuts.length - 1; page++) {
      const from = cuts[page]
      const to = cuts[page + 1]
      if (to - from < 1) continue
      if (page > 0) pdf.addPage()

      const slice = document.createElement('canvas')
      slice.width = canvas.width
      slice.height = Math.max(1, Math.round((to - from) * ratio))
      const context = slice.getContext('2d')
      if (!context) throw new Error('This browser could not draw the PDF.')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, slice.width, slice.height)
      context.drawImage(canvas, 0, Math.round(from * ratio), canvas.width, slice.height, 0, 0, slice.width, slice.height)

      const offsetMm = page === 0 ? 0 : TOP_MARGIN_MM
      pdf.addImage(slice.toDataURL('image/jpeg', 0.9), 'JPEG', 0, offsetMm, A4_WIDTH_MM, (to - from) / pxPerMm, undefined, 'FAST')

      // Keep links (Google Maps, phone, e-mail, website) clickable in the PDF.
      doc.querySelectorAll<HTMLAnchorElement>('.sheet a[href]').forEach((anchor) => {
        const href = anchor.getAttribute('href') ?? ''
        if (!/^(https?:|mailto:|tel:)/i.test(href)) return
        const rect = relative(anchor)
        const middle = (rect.top + rect.bottom) / 2
        if (middle < from || middle >= to) return
        const left = anchor.getBoundingClientRect().left - box.left
        pdf.link(
          left / pxPerMm,
          offsetMm + (rect.top - from) / pxPerMm,
          anchor.getBoundingClientRect().width / pxPerMm,
          (rect.bottom - rect.top) / pxPerMm,
          { url: href },
        )
      })
    }

    const name = typeof fileName === 'function' ? fileName(doc.title) : fileName
    return new File([pdf.output('blob')], name, { type: 'application/pdf' })
  } finally {
    frame.remove()
  }
}
