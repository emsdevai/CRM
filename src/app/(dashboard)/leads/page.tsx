import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { LeadsShell } from '@/components/leads/leads-shell'
import type { LeadWithAssignee, Profile, Role } from '@/lib/types/database'
import { getCurrentUserProfile, getRequestUser, getTeamMemberIds } from '@/lib/server/context'
import { getStaffDirectory } from '@/lib/server/staff-directory'

interface LeadsPageProps {
  searchParams: Promise<{
    view?: string
    stage?: string
    q?: string
    assignee?: string
  }>
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const params = await searchParams
  const view = params.view === 'pipeline' ? 'pipeline' : 'list'
  const stageFilter = params.stage ?? ''
  const searchQuery = params.q ?? ''
  const assigneeFilter = params.assignee ?? ''

  const supabase = await createClient()

  // ── Auth ──────────────────────────────────────────────────────────────────
  const {
    data: { user },
  } = await getRequestUser()
  if (!user) redirect('/login')

  const { profile: profileData } = await getCurrentUserProfile()

  const profile = profileData as Profile | null
  if (!profile) redirect('/login')

  // Everyone on the staff sees every lead. Who may change one is decided on
  // the lead itself (lib/lead-access.ts).

  // ── Salespeople: everyone for the filter, the manager's own team for the form
  // (an admin can hold leads too, so the filter lists the whole staff)
  const filterPeople = await getStaffDirectory(supabase)
  const salesStaff = filterPeople.filter(p => p.role === 'salesperson' || p.role === 'manager')
  const teamIds =
    profile.role === 'manager' ? [user.id, ...(await getTeamMemberIds(user.id))] : null


  // ── Fetch leads ───────────────────────────────────────────────────────────
  let leadsQuery = supabase
    .from('leads')
    .select('*, assignee:profiles!leads_assigned_to_fkey(*)')
    .order('created_at', { ascending: false })

  // Filters
  if (stageFilter) {
    leadsQuery = leadsQuery.eq('stage', stageFilter)
  }
  if (searchQuery) {
    leadsQuery = leadsQuery.or(
      `name.ilike.%${searchQuery}%,phone.ilike.%${searchQuery}%`,
    )
  }
  if (assigneeFilter) {
    leadsQuery = leadsQuery.eq('assigned_to', assigneeFilter)
  }


  // ── Compute stats (all leads) ─────────────────────────────────
  const statsQuery = supabase.from('leads').select('stage, updated_at')

  // The two reads are independent — run them together.
  const [{ data: leadsData }, { data: allLeads }] = await Promise.all([leadsQuery, statsQuery])
  const typedSalespeople = teamIds ? salesStaff.filter(p => teamIds.includes(p.id)) : salesStaff
  // A salesperson cannot read a colleague's profile, so the joined assignee
  // comes back empty for other people's leads: fill the name in from the directory.
  const staffById = new Map(filterPeople.map(p => [p.id, p]))
  const leads = ((leadsData ?? []) as unknown as LeadWithAssignee[]).map(lead =>
    lead.assignee || !lead.assigned_to
      ? lead
      : { ...lead, assignee: staffById.get(lead.assigned_to) ?? null },
  ) as LeadWithAssignee[]
  const allLeadsData = (allLeads ?? []) as Array<{
    stage: string
    updated_at: string
  }>

  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  const stats = {
    newCount: allLeadsData.filter(l => l.stage === 'New').length,
    inProgressCount: allLeadsData.filter(l =>
      ['Contacted', 'Qualified', 'Quotation Sent', 'Negotiation'].includes(
        l.stage,
      ),
    ).length,
    wonThisMonth: allLeadsData.filter(
      l =>
        l.stage === 'Won' && new Date(l.updated_at) >= monthStart,
    ).length,
    lostThisMonth: allLeadsData.filter(
      l =>
        l.stage === 'Lost' && new Date(l.updated_at) >= monthStart,
    ).length,
  }

  return (
    <div className="max-w-screen-xl mx-auto">
      <LeadsShell
        leads={leads}
        salespeople={typedSalespeople}
        filterPeople={filterPeople}
        currentUserId={user.id}
        stats={stats}
        currentView={view}
        currentStage={stageFilter}
        currentSearch={searchQuery}
        currentAssignee={assigneeFilter}
        userRole={profile.role as Role}
      />
    </div>
  )
}
