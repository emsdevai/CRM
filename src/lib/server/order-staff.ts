import 'server-only'

import { accessFor, canOpen, type AppRole } from '@/lib/access'
import type { OrderViewer } from '@/lib/orders'
import type { createServiceClient } from '@/lib/server/service-client'
import type { Role } from '@/lib/types/database'

type Db = ReturnType<typeof createServiceClient>

export interface OrderPerson {
  id: string
  name: string
  roleName: string
}

export interface StaffMember extends OrderPerson {
  role: Role
  role_id: string | null
  viewer: OrderViewer
  opensOrders: boolean
}

/** Everyone, with what they may see of orders. */
export async function readStaff(db: Db): Promise<StaffMember[]> {
  const [{ data: people, error }, { data: roles }] = await Promise.all([
    db.from('profiles').select('*').order('name'),
    db.from('app_roles').select('*'),
  ])
  if (error) throw error
  const all = (people ?? []) as { id: string; name: string | null; role: Role; manager_id: string | null; custom_role_id?: string | null }[]
  return all.map((person) => {
    const role = ((roles ?? []) as AppRole[]).find((r) => (person.custom_role_id ? r.id === person.custom_role_id : r.key === person.role)) ?? null
    const access = accessFor(person, role)
    return {
      id: person.id,
      name: person.name ?? 'No name',
      roleName: access.roleName,
      role: person.role,
      role_id: role?.id ?? null,
      opensOrders: canOpen(access, 'orders'),
      viewer: { id: person.id, access, teamIds: person.role === 'manager' ? all.filter((p) => p.manager_id === person.id).map((p) => p.id) : [] },
    }
  })
}
