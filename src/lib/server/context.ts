import 'server-only'

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { Profile } from '@/lib/types/database'

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>

/** The signed-in user, as far as the server needs to know them. */
export interface RequestUser {
  id: string
  email: string | null
}

interface RequestUserResult {
  data: { user: RequestUser | null }
  error: { message: string } | null
}

/**
 * Who is making this request. Same shape as `supabase.auth.getUser()`, without the
 * network round trip.
 *
 * The session token is a signed JWT, so its signature and expiry are checked here
 * against the project's public signing keys (fetched once and kept in memory)
 * instead of asking the Auth server on every call. If that is not possible — no
 * session, an older symmetric-key project, a verification failure — it falls back
 * to `getUser()`, which is what every caller used before.
 *
 * Memoised per request: a page, its layout and all the data helpers they call
 * share one answer.
 */
const resolveRequestUser = cache(async (): Promise<RequestUserResult> => {
  const supabase = await createClient()

  const auth = supabase.auth as unknown as {
    getClaims?: () => Promise<{
      data: { claims?: { sub?: unknown; email?: unknown } } | null
      error: { message: string } | null
    }>
  }

  if (typeof auth.getClaims === 'function') {
    try {
      const { data, error } = await auth.getClaims()
      const sub = data?.claims?.sub
      if (!error && typeof sub === 'string' && sub.length > 0) {
        const email = data?.claims?.email
        return {
          data: { user: { id: sub, email: typeof email === 'string' ? email : null } },
          error: null,
        }
      }
    } catch {
      // fall through to the Auth server
    }
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  return {
    data: { user: user ? { id: user.id, email: user.email ?? null } : null },
    error: error ? { message: error.message } : null,
  }
})

/**
 * Drop-in for `supabase.auth.getUser()` on the server. The argument is ignored — it
 * only exists so call sites read the same as before.
 */
export async function getRequestUser(_client?: unknown): Promise<RequestUserResult> {
  return resolveRequestUser()
}

/**
 * The caller's Supabase client, identity and profile row — one profile query per
 * request no matter how many helpers ask.
 */
export const getCurrentUserProfile = cache(
  async (): Promise<{
    supabase: SupabaseServerClient
    user: RequestUser | null
    profile: Profile | null
  }> => {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await resolveRequestUser()
    if (error || !user) return { supabase, user: null, profile: null }

    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single()

    return { supabase, user, profile: (profile as Profile | null) ?? null }
  },
)

/** Ids of the people who report to this manager. One query per request. */
export const getTeamMemberIds = cache(async (managerId: string): Promise<string[]> => {
  const supabase = await createClient()
  const { data } = await supabase.from('profiles').select('id').eq('manager_id', managerId)
  return ((data ?? []) as { id: string }[]).map((member) => member.id)
})

/**
 * Everything a server-side read needs to know about the caller.
 *
 * `scopeIds` is the set of salesperson ids whose records the caller may see:
 *   - admin        → null (no restriction)
 *   - manager      → themselves + their direct reports
 *   - salesperson  → themselves
 *
 * Row Level Security enforces the same rule in the database. Filtering here as
 * well keeps the app correct even if a policy is ever loosened by hand.
 */
export interface SessionContext {
  supabase: SupabaseServerClient
  userId: string
  profile: Profile
  scopeIds: string[] | null
}

export async function getSessionContext(): Promise<SessionContext | null> {
  const { supabase, user, profile } = await getCurrentUserProfile()
  if (!user || !profile) return null

  let scopeIds: string[] | null = [user.id]
  if (profile.role === 'admin') {
    scopeIds = null
  } else if (profile.role === 'manager') {
    scopeIds = [user.id, ...(await getTeamMemberIds(user.id))]
  }

  return { supabase, userId: user.id, profile, scopeIds }
}

/** Postgres "undefined column" / PostgREST "column not in schema cache". */
export function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /column .* does not exist|could not find the .* column/i.test(error.message ?? '')
  )
}

/** Postgres "undefined table/function" / PostgREST "not found in schema cache". */
export function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    error.code === 'PGRST205' ||
    /does not exist|could not find the (table|function)/i.test(error.message ?? '')
  )
}
