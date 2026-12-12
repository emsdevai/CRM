'use client'

// The product's QR code with its print buttons. (QR only: the linear barcode
// option was removed at the customer's request.) Printing goes through the QR
// card page, so a single card looks the same as the cards on a full sheet.

import { QRCodeSVG } from 'qrcode.react'
import { Printer, LayoutGrid } from 'lucide-react'
import { cn } from '@/lib/utils'

interface BarcodeDisplayProps {
  /** What the QR code holds (the product's code, else its SKU). */
  value: string
  sku: string
  productName: string
  productId?: string
  showPrintButton?: boolean
  className?: string
}

export function BarcodeDisplay({
  value,
  sku,
  productName,
  productId,
  showPrintButton = true,
  className,
}: BarcodeDisplayProps) {
  const cardsHref = productId ? `/inventory/qr-cards?ids=${productId}` : null

  return (
    <div className={cn('flex flex-col items-center gap-4', className)}>
      <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm flex flex-col items-center gap-3">
        <QRCodeSVG
          id={`qr-${sku}`}
          value={value}
          size={180}
          level="M"
          bgColor="#ffffff"
          fgColor="#18181b"
        />
        <div className="text-center">
          <p className="text-xs font-semibold text-zinc-700 truncate max-w-[180px]">{productName}</p>
          <p className="text-xs font-mono text-zinc-400 mt-0.5">SKU: {sku}</p>
        </div>
      </div>

      {showPrintButton && cardsHref && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <a
            href={`${cardsHref}&print=1`}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 active:bg-blue-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
          >
            <Printer className="w-4 h-4" />
            Print QR Card
          </a>
          <a
            href={`${cardsHref}&copies=8&print=1`}
            target="_blank"
            rel="noopener"
            title="Eight copies of this card on one A4 sheet"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-zinc-700 border border-zinc-200 bg-white hover:bg-zinc-50 transition-colors"
          >
            <LayoutGrid className="w-4 h-4" />
            Sheet of 8
          </a>
        </div>
      )}
    </div>
  )
}
