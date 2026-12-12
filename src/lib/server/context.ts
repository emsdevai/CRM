import 'server-only'

import { createClient } from '@/lib/supabase/server'
import type { Profile } from '@/lib/types/database'

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>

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
  const supabase = await createClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) return null

  const { data: profileData } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  const profile = profileData as Profile | null
  if (!profile) return null

  let scopeIds: string[] | null = [user.id]
  if (profile.role === 'admin') {
    scopeIds = null
  } else if (profile.role === 'manager') {
    const { data: team } = await supabase
      .from('profiles')
      .select('id')
      .eq('manager_id', user.id)
    scopeIds = [user.id, ...((team ?? []) as { id: string }[]).map((member) => member.id)]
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
