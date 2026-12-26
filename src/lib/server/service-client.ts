import 'server-only'

import { createServerClient } from '@supabase/ssr'

/**
 * A client with the service key: it skips row security, so whoever calls it must
 * have checked the person first. (.trim() matters: a value pasted into Vercel can
 * end in a line break, which makes the request header invalid.)
 */
export function createServiceClient() {
  return createServerClient(
    (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim(),
    (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim(),
    {
      cookies: { getAll: () => [], setAll: () => {} },
      auth: { autoRefreshToken: false, persistSession: false },
    },
  )
}
