// =============================================================================
// Product photos in printed documents (quotation, invoice).
//
// The documents used to download every photo at full size on the server and
// paste it into the page as base64. A few phone photos made the page tens of
// megabytes, and nothing appeared until all of them had been fetched.
//
// Instead the page now points at a small, cached copy made by the image
// optimiser, so the document opens at once and the browser loads the photos in
// parallel. `fallback` is the original file, used if the small copy fails.
// =============================================================================

const OPTIMISABLE = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/storage\/v1\/object\/public\//i

export interface DocumentImage {
  src: string
  /** Original URL to retry with if `src` fails to load; null when they are the same. */
  fallback: string | null
}

/** `width` must be one of the sizes the image optimiser accepts (…, 256, 384, 640, …). */
export function documentImage(url: string | null | undefined, width: 256 | 384 | 640 = 384): DocumentImage | null {
  const value = (url ?? '').trim()
  if (!value) return null
  if (!OPTIMISABLE.test(value)) return { src: value, fallback: null }
  return {
    src: `/_next/image?url=${encodeURIComponent(value)}&w=${width}&q=75`,
    fallback: value,
  }
}
