// Server-side check behind every action that changes a lead.
// The rule itself lives in lib/lead-access.ts.

import { getCurrentUserProfile, getTeamMemberIds } from '@/lib/server/context'
import { canEditLead, LEAD_VIEW_ONLY_MESSAGE, type LeadActor } from '@/lib/lead-access'
import type { Profile } from '@/lib/types/database'

export async function leadActorFor(profile: Pick<Profile, 'id' | 'role'>): Promise<LeadActor> {
  return {
    role: profile.role as LeadActor['role'],
    userId: profile.id,
    teamIds: profile.role === 'manager' ? await getTeamMemberIds(profile.id) : [],
  }
}

export type LeadEditCheck =
  | { ok: true; assignedTo: string | null; stage: string }
  | { ok: false; error: string }

/** May the signed-in person change this lead? */
export async function checkLeadEdit(leadId: string): Promise<LeadEditCheck> {
  const { supabase, user, profile } = await getCurrentUserProfile()
  if (!user || !profile) return { ok: false, error: 'Not authenticated' }

  const { data: lead } = await supabase.from('leads').select('assigned_to, stage').eq('id', leadId).maybeSingle()
  if (!lead) return { ok: false, error: 'Lead not found' }

  const row = lead as { assigned_to: string | null; stage: string }
  if (!canEditLead(await leadActorFor(profile), row.assigned_to)) {
    return { ok: false, error: LEAD_VIEW_ONLY_MESSAGE }
  }
  return { ok: true, assignedTo: row.assigned_to, stage: row.stage }
}
