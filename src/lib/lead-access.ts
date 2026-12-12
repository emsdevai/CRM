// Who may change a lead.
//
// Everybody on the staff can SEE every lead. Changing one — editing it, moving
// its stage, adding notes, making a quotation for it — is limited:
//   admin        → any lead
//   manager      → leads assigned to themselves or to their team
//   salesperson  → only leads assigned to them
// A lead assigned to nobody can only be changed by an admin (who assigns it).
//
// Import-free, so it runs in the browser, on the server and in the unit tests.

export type LeadActorRole = 'admin' | 'manager' | 'salesperson'

export interface LeadActor {
  role: LeadActorRole
  userId: string
  /** For a manager: the ids of the people who report to them. */
  teamIds?: readonly string[]
}

export function canEditLead(actor: LeadActor, assignedTo: string | null | undefined): boolean {
  if (actor.role === 'admin') return true
  if (!assignedTo) return false
  if (assignedTo === actor.userId) return true
  return actor.role === 'manager' && (actor.teamIds ?? []).includes(assignedTo)
}

export const LEAD_VIEW_ONLY_MESSAGE =
  'This lead is assigned to someone else. Only the assigned salesperson or an admin can change it.'
