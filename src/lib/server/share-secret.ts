// Server-only: the secret that signs customer share links (see lib/share-link).
// SHARE_LINK_SECRET if set, otherwise derived from the service key that the
// server already holds. Empty string when neither exists: sharing is then off.
import { createHash } from 'node:crypto'

export function shareSecret(): string {
  const own = (process.env.SHARE_LINK_SECRET ?? '').trim()
  if (own) return own
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!serviceKey) return ''
  return createHash('sha256').update(`jb-share-link:${serviceKey}`).digest('hex')
}
