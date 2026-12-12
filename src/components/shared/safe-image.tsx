'use client'

// A product photo that cannot break the page.
//
// next/image throws when a photo's address is on a host that is not listed in
// next.config (for example a link pasted in a CSV import), which took down the
// whole screen. This draws the photo with a plain <img>: photos in the project's
// own storage are still loaded as a small cached copy, anything else is shown as
// it is, and a photo that fails to load simply leaves its box empty.

import { useState } from 'react'
import { documentImage } from '@/lib/utils/document-image'

export function SafeImage({
  src,
  alt,
  width,
  height,
  className,
}: {
  src: string
  alt: string
  width?: number
  height?: number
  className?: string
}) {
  const image = documentImage(src, (width ?? 0) > 128 ? 384 : 256)
  const [current, setCurrent] = useState(image?.src ?? src)
  const [failed, setFailed] = useState(false)
  if (!current || failed) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={current}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (image?.fallback && current !== image.fallback) setCurrent(image.fallback)
        else setFailed(true)
      }}
    />
  )
}
