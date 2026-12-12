// Names of everyone on the staff, for "assigned to" and "written by" labels.
//
// A salesperson cannot read other people's profiles (those hold e-mail, phone,
// targets and discount limits). Migration 0018 adds staff_directory(), which
// gives out id, name and role only. Until it has been run, this falls back to
// whatever profiles the caller is allowed to read.

import type { createClient } from '@/lib/supabase/server'
import type { Profile } from '@/lib/types/database'

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>

export async function getStaffDirectory(supabase: SupabaseServerClient): Promise<Profile[]> {
  const directory = await supabase.rpc('staff_directory')
  const rows = directory.error
    ? ((await supabase.from('profiles').select('id, name, role').order('name')).data ?? [])
    : (directory.data ?? [])

  return (rows as { id: string; name: string | null; role: string }[]).map(
    (row) => ({ id: row.id, name: row.name, role: row.role, email: '' }) as unknown as Profile,
  )
}
