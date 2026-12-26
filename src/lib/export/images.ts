// Photo files: what counts as an image, safe file names, and where photos are kept.

export const PHOTO_BUCKETS = ['product-images', 'order-photos'] as const
export type PhotoBucket = (typeof PHOTO_BUCKETS)[number]

export const isPhotoBucket = (value: unknown): value is PhotoBucket => PHOTO_BUCKETS.includes(value as PhotoBucket)

/** Judged by the first bytes, never by the name. */
export function sniffImage(bytes: Uint8Array): { ext: string; mime: string } | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return { ext: 'png', mime: 'image/png' }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return { ext: 'gif', mime: 'image/gif' }
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return { ext: 'avif', mime: 'image/avif' }
  return null
}

/** A path inside a photo folder that cannot point anywhere else. */
export function isSafePhotoPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    path.length <= 500 &&
    !/[\\\u0000-\u001f\u007f?#%]/.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  )
}

/** A name every computer accepts: "SOFA/12: blue" → "SOFA-12- blue". */
export function safeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80)
  return clean || 'photo'
}

/** Hands out each file name once: "SOFA.jpg", then "SOFA (2).jpg". */
export function uniqueNames(): (base: string, ext: string) => string {
  const used = new Set<string>()
  return (base, ext) => {
    const clean = safeFileName(base)
    for (let n = 1; ; n++) {
      const name = `${clean}${n > 1 ? ` (${n})` : ''}.${ext}`
      if (!used.has(name.toLowerCase())) {
        used.add(name.toLowerCase())
        return name
      }
    }
  }
}

/** Where the photos of the public folder are reached, for a given Supabase project. */
export const publicPhotoBase = (supabaseUrl: string): string =>
  `${supabaseUrl.trim().replace(/\/+$/, '')}/storage/v1/object/public/product-images/`

/**
 * Photo links in the records carry the address of the Supabase project they were
 * saved in. After a move they must point at the new one, but only for photos
 * that came along in the backup; for the rest the old link is the only copy.
 */
export function movePhotoLinks<T>(value: T, from: string, to: string, moved: ReadonlySet<string>): T {
  if (!from || from === to) return value
  const walk = (entry: unknown): unknown => {
    if (typeof entry === 'string') {
      if (!entry.startsWith(from)) return entry
      let path = entry.slice(from.length)
      try {
        path = decodeURIComponent(path)
      } catch {
        // not an encoded link: use it as it is
      }
      return moved.has(path) ? to + entry.slice(from.length) : entry
    }
    if (Array.isArray(entry)) return entry.map(walk)
    if (entry && typeof entry === 'object') return Object.fromEntries(Object.entries(entry).map(([key, inner]) => [key, walk(inner)]))
    return entry
  }
  return walk(value) as T
}
