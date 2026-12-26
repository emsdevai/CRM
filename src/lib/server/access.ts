import 'server-only'

import { cache } from 'react'
import { redirect } from 'next/navigation'
import { accessFor, canOpen, canOpenAny, firstPage, type Access, type AppRole, type TabKey } from '@/lib/access'
import { getCurrentUserProfile, type RequestUser } from '@/lib/server/context'
import type { Profile } from '@/lib/types/database'

/** The stored settings of a person's role; null before migration 0025 has been run. */
async function readRole(
  supabase: Awaited<ReturnType<typeof getCurrentUserProfile>>['supabase'],
  profile: Profile,
): Promise<AppRole | null> {
  if (profile.role === 'admin') return null
  const query = supabase.from('app_roles').select('*')
  const { data, error } = await (profile.custom_role_id
    ? query.eq('id', profile.custom_role_id)
    : query.eq('key', profile.role)
  ).maybeSingle()
  if (error) return null
  return data as AppRole | null
}

/** Who is asking and what they may open. One lookup per request. */
export const getCurrentAccess = cache(
  async (): Promise<{ user: RequestUser; profile: Profile; access: Access; appRole: AppRole | null } | null> => {
    const { supabase, user, profile } = await getCurrentUserProfile()
    if (!user || !profile) return null
    const appRole = await readRole(supabase, profile)
    return { user, profile, access: accessFor(profile, appRole), appRole }
  },
)

/** For a page: sends the person elsewhere when the admin has not ticked this tab for them. */
export async function requireTab(tab: TabKey): Promise<void> {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === 'true') return
  const current = await getCurrentAccess()
  if (!current) redirect('/login')
  if (!canOpen(current.access, tab)) redirect(firstPage(current.access))
}

export async function requireAdminPage(): Promise<void> {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === 'true') return
  const current = await getCurrentAccess()
  if (!current) redirect('/login')
  if (current.access.role !== 'admin') redirect(firstPage(current.access))
}

export const NO_TAB_ACCESS = 'Your role does not have access to this. Ask an admin to turn it on.'

/** For a server action or API route: an error to return when none of these tabs is allowed. */
export async function tabError(...tabs: TabKey[]): Promise<string | null> {
  const current = await getCurrentAccess()
  if (!current) return 'Unauthorized'
  return canOpenAny(current.access, tabs) ? null : NO_TAB_ACCESS
}
