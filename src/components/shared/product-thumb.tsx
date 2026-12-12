'use client'

// A product photo for lists. The inventory list used to load every product's
// full-size photo into a 40 px box, which made the page heavy enough to stop
// scrolling on a phone. This asks for a small cached copy instead, loads it only
// when it is about to be seen, and can show a bigger preview on hover.
//
// Only two sizes are ever requested (256 and 384, the latter shared with the
// printed documents and QR cards) so the image optimiser makes at most two
// copies per photo. If a small copy cannot be made the original is used.

import { useState } from 'react'
import { ImageIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { documentImage } from '@/lib/utils/document-image'

function SmallPhoto({
  url,
  width,
  alt,
  className,
  onFailed,
}: {
  url: string
  width: 256 | 384
  alt: string
  className?: string
  onFailed?: () => void
}) {
  const image = documentImage(url, width)
  const [src, setSrc] = useState(image?.src ?? url)
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (image?.fallback && src !== image.fallback) setSrc(image.fallback)
        else onFailed?.()
      }}
    />
  )
}

const PREVIEW_SIZE = 224

export function ProductThumb({
  url,
  alt,
  width = 256,
  className,
  imageClassName,
  iconClassName = 'w-4 h-4',
  hoverPreview = false,
}: {
  url: string | null | undefined
  alt: string
  /** 256 for small thumbnails, 384 for cards. */
  width?: 256 | 384
  /** The box: give it a size. */
  className?: string
  imageClassName?: string
  iconClassName?: string
  /** Show a larger copy next to the thumbnail while the pointer is over it. */
  hoverPreview?: boolean
}) {
  const [failed, setFailed] = useState(false)
  // Where to draw the preview. It is positioned against the window, so a scrolling
  // table around the thumbnail cannot clip it.
  const [preview, setPreview] = useState<{ left: number; top: number } | null>(null)
  const src = (url ?? '').trim()

  function showPreview(event: React.MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const left =
      box.right + 12 + PREVIEW_SIZE > window.innerWidth
        ? Math.max(8, box.left - 12 - PREVIEW_SIZE)
        : box.right + 12
    const top = Math.min(
      Math.max(8, box.top + box.height / 2 - PREVIEW_SIZE / 2),
      window.innerHeight - PREVIEW_SIZE - 8,
    )
    setPreview({ left, top })
  }

  return (
    <div
      className={cn('relative flex items-center justify-center bg-zinc-100', className)}
      onMouseEnter={hoverPreview ? showPreview : undefined}
      onMouseLeave={hoverPreview ? () => setPreview(null) : undefined}
    >
      {!src || failed ? (
        <ImageIcon className={cn('text-zinc-300', iconClassName)} />
      ) : (
        <SmallPhoto
          key={src}
          url={src}
          width={width}
          alt={alt}
          className={cn('absolute inset-0 h-full w-full object-cover', imageClassName)}
          onFailed={() => setFailed(true)}
        />
      )}

      {/* The larger copy is only requested once the pointer is actually over the thumbnail. */}
      {hoverPreview && preview && src && !failed && (
        <div
          className="pointer-events-none fixed z-50 hidden overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl sm:block"
          style={{ left: preview.left, top: preview.top, width: PREVIEW_SIZE, height: PREVIEW_SIZE }}
          aria-hidden="true"
        >
          <SmallPhoto key={src} url={src} width={384} alt="" className="h-full w-full object-contain" />
        </div>
      )}
    </div>
  )
}
