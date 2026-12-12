'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { documentImage } from '@/lib/utils/document-image'

export interface QrCardProduct {
  id: string
  name: string
  description: string | null
  sku: string
  barcode: string | null
  image_url: string | null
}

export const CARDS_PER_SHEET = 8

/** Splits the cards into sheets of eight. */
export function chunkCards<T>(cards: T[], size = CARDS_PER_SHEET): T[][] {
  const sheets: T[][] = []
  for (let i = 0; i < cards.length; i += size) sheets.push(cards.slice(i, i + size))
  return sheets
}

// Visiting-card size (90 × 54 mm), two across and four down on A4.
const SHEET_CSS = `
  .qr-root { min-height: 100vh; background: #e9e9ec; color: #111; }
  .qr-toolbar {
    position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 8px 12px;
    align-items: center; justify-content: center; padding: 10px 12px;
    background: #1f1f23; color: #fff; font-size: 13px;
  }
  .qr-toolbar button, .qr-toolbar select {
    font: inherit; font-weight: 600; color: #fff; background: #3a3a41; border: 0;
    border-radius: 8px; padding: 7px 14px; cursor: pointer;
  }
  .qr-toolbar .primary { background: #9c4a1a; }
  .qr-toolbar .hint { color: #b9b9c2; }
  .qr-pages { overflow-x: auto; padding: 14px 0; }
  .qr-page {
    width: 210mm; height: 296mm; margin: 0 auto 14px; background: #fff;
    box-shadow: 0 2px 18px rgba(0,0,0,.18);
    display: grid; grid-template-columns: 90mm 90mm; grid-auto-rows: 54mm;
    gap: 6mm 8mm; justify-content: center; align-content: start; padding-top: 31mm;
    break-after: page; page-break-after: always;
  }
  .qr-page:last-child { break-after: auto; page-break-after: auto; }
  .qr-card {
    width: 90mm; height: 54mm; box-sizing: border-box; overflow: hidden; background: #fff;
    border: 0.25mm dashed #b5b5b5; border-radius: 2.5mm; padding: 2.4mm 4mm 2.2mm;
    display: flex; flex-direction: column;
    font-family: 'Segoe UI', Helvetica, Arial, sans-serif;
  }
  .qr-logo { height: 9.5mm; display: flex; align-items: center; justify-content: center; flex: none; }
  .qr-logo img { height: 100%; width: auto; display: block; }
  .qr-body {
    flex: none; height: 27mm; margin-top: 1.4mm;
    display: flex; align-items: center; justify-content: space-between; gap: 4mm;
  }
  .qr-photo {
    width: 38mm; height: 27mm; border-radius: 1.6mm; overflow: hidden; background: #f7f7f8;
    display: flex; align-items: center; justify-content: center; flex: none;
    font-size: 6.5pt; color: #a1a1aa;
  }
  .qr-photo img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .qr-code { width: 27mm; height: 27mm; flex: none; margin-right: 5mm; }
  .qr-code svg { width: 100%; height: 100%; display: block; }
  .qr-text { margin-top: 1.5mm; text-align: center; min-height: 0; overflow: hidden; }
  .qr-name {
    font-size: 8.6pt; font-weight: 700; line-height: 1.15; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1;
  }
  .qr-name.alone { -webkit-line-clamp: 2; }
  .qr-desc {
    font-size: 6.6pt; line-height: 1.2; color: #3f3f46; margin-top: .5mm; overflow: hidden;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  }
  .qr-empty { padding: 60px 20px; text-align: center; color: #52525b; font-size: 14px; }
  @page { size: A4; margin: 0; }
  @media print {
    html, body { background: #fff !important; }
    .qr-root { background: #fff; min-height: 0; }
    .qr-toolbar { display: none !important; }
    .qr-pages { padding: 0; overflow: visible; }
    .qr-page { margin: 0; box-shadow: none; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`

function CardPhoto({ url }: { url: string | null }) {
  const image = documentImage(url, 384)
  const [src, setSrc] = useState(image?.src ?? url ?? '')
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span>No photo</span>
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      onError={() => {
        // The small copy could not be made: fall back to the original once.
        if (image?.fallback && src !== image.fallback) setSrc(image.fallback)
        else setFailed(true)
      }}
    />
  )
}

export function QrCardSheet({
  products,
  initialCopies = 1,
  autoPrint = false,
}: {
  products: QrCardProduct[]
  initialCopies?: number
  autoPrint?: boolean
}) {
  const [copies, setCopies] = useState(initialCopies)
  const rootRef = useRef<HTMLDivElement>(null)
  const printedRef = useRef(false)

  const cards = useMemo(
    () => products.flatMap((product) => Array.from({ length: copies }, (_, copy) => ({ product, key: `${product.id}-${copy}` }))),
    [products, copies],
  )
  const sheets = useMemo(() => chunkCards(cards), [cards])

  // "Print" from Inventory: open the print dialog once every photo has loaded.
  useEffect(() => {
    if (!autoPrint || printedRef.current || products.length === 0) return
    printedRef.current = true
    const images = Array.from(rootRef.current?.querySelectorAll('img') ?? [])
    const pending = images
      .filter((img) => !img.complete)
      .map((img) => new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true })
        img.addEventListener('error', () => resolve(), { once: true })
      }))
    let cancelled = false
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 8000))
    Promise.race([Promise.all(pending), timeout]).then(() => {
      if (!cancelled) setTimeout(() => window.print(), 250)
    })
    return () => { cancelled = true }
  }, [autoPrint, products.length])

  return (
    <div className="qr-root" ref={rootRef}>
      <style>{SHEET_CSS}</style>

      <div className="qr-toolbar">
        <button type="button" className="primary" onClick={() => window.print()} disabled={products.length === 0}>
          Print / Save as PDF
        </button>
        <label>
          Copies of each card{' '}
          <select value={copies} onChange={(e) => setCopies(Number(e.target.value))}>
            {[1, 2, 4, 8].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <span className="hint">
          {cards.length} card{cards.length === 1 ? '' : 's'} · {sheets.length} A4 sheet{sheets.length === 1 ? '' : 's'} · 8 per sheet.
          In the print dialog choose A4, margins “None”, scale 100%.
        </span>
      </div>

      {products.length === 0 ? (
        <p className="qr-empty">No products were selected. Go back to Inventory, choose “Select for QR” and tick the products.</p>
      ) : (
        <div className="qr-pages">
          {sheets.map((sheet, index) => (
            <div className="qr-page" key={index}>
              {sheet.map(({ product, key }) => {
                const description = (product.description ?? '').trim()
                return (
                  <div className="qr-card" key={key}>
                    <div className="qr-logo">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/brand/jangid-logo.png" alt="Jangid — since 1965" />
                    </div>
                    <div className="qr-body">
                      <div className="qr-photo"><CardPhoto url={product.image_url} /></div>
                      <div className="qr-code">
                        <QRCodeSVG
                          value={product.barcode || product.sku}
                          size={200}
                          level="M"
                          bgColor="#ffffff"
                          fgColor="#111111"
                        />
                      </div>
                    </div>
                    <div className="qr-text">
                      <div className={description ? 'qr-name' : 'qr-name alone'}>{product.name}</div>
                      {description && <div className="qr-desc">{description}</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
