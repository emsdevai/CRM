'use server'

// What an admin sets up without a developer: the drop-down lists, the roles with
// their tabs, the order departments, stages and alerts.

import { revalidatePath } from 'next/cache'
import { cleanTabs, roleProblem, type AppRole } from '@/lib/access'
import type { ListChange, Lists } from '@/lib/lists'
import { cleanStages, readOrderSettings, type OrderSettings } from '@/lib/orders'
import { applyListChange, getOrderSettings, requireAdminUser, saveSetting } from '@/lib/server/setup'
import { isMissingRelationError, isMissingColumnError } from '@/lib/server/context'

type Result = { error: string | null }

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.')
const ROLES_SETUP = 'Roles cannot be used yet: database file 0025 has to be run in Supabase first.'
const ORDERS_SETUP = 'Orders cannot be used yet: database file 0026 has to be run in Supabase first.'

export async function changeList(change: ListChange): Promise<{ data: Lists | null; error: string | null }> {
  try {
    return { data: await applyListChange(change), error: null }
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export async function getRoles(): Promise<{ data: (AppRole & { people: number })[]; error: string | null }> {
  try {
    const { db } = await requireAdminUser()
    const { data, error } = await db.from('app_roles').select('*').order('created_at').order('name')
    if (error) return { data: [], error: isMissingRelationError(error) ? ROLES_SETUP : error.message }
    const { data: people } = await db.from('profiles').select('role, custom_role_id')
    const count = (role: AppRole) =>
      (people ?? []).filter((person) => (role.key ? !person.custom_role_id && person.role === role.key : person.custom_role_id === role.id)).length
    return { data: ((data ?? []) as AppRole[]).map((role) => ({ ...role, people: count(role) })), error: null }
  } catch (err) {
    return { data: [], error: message(err) }
  }
}

export interface RoleInput {
  id?: string | null
  name: string
  base_role: 'manager' | 'salesperson'
  tabs: string[]
  max_discount_pct: number | null
  approval_above_pct: number | null
  orders_scope: 'all' | 'own'
  orders_create: boolean
  orders_customer: boolean
}

export async function saveRole(input: RoleInput): Promise<Result> {
  try {
    const { db } = await requireAdminUser()

    let existing: AppRole | null = null
    if (input.id) {
      const { data } = await db.from('app_roles').select('*').eq('id', input.id).maybeSingle()
      existing = data as AppRole | null
      if (!existing) return { error: 'This role was not found' }
    }

    const shared = {
      tabs: cleanTabs(input.tabs),
      orders_scope: input.orders_scope === 'all' ? 'all' : 'own',
      orders_create: input.orders_create === true,
      orders_customer: input.orders_customer === true,
      updated_at: new Date().toISOString(),
    }

    // Manager and Salesperson keep their name and their own discount rules.
    if (existing?.key) {
      if (shared.tabs.length === 0) return { error: 'Tick at least one tab this role can see' }
      const { error } = await db.from('app_roles').update(shared).eq('id', existing.id)
      if (error) return { error: error.message }
    } else {
      const problem = roleProblem(input)
      if (problem) return { error: problem }
      const max = Number(input.max_discount_pct ?? 0)
      const row = {
        ...shared,
        name: input.name.trim(),
        base_role: input.base_role === 'manager' ? 'manager' : 'salesperson',
        max_discount_pct: max,
        approval_above_pct: Math.min(max, Number(input.approval_above_pct ?? max)),
      }
      const { error } = existing
        ? await db.from('app_roles').update(row).eq('id', existing.id)
        : await db.from('app_roles').insert(row)
      if (error) {
        if (error.code === '23505') return { error: `There is already a role called "${row.name}"` }
        return { error: isMissingRelationError(error) ? ROLES_SETUP : error.message }
      }
      // Whose records they see is stored on each person, so it follows the role.
      if (existing && existing.base_role !== row.base_role) {
        const { error: peopleError } = await db.from('profiles').update({ role: row.base_role }).eq('custom_role_id', existing.id)
        if (peopleError) return { error: `The role was saved, but not for the people who have it: ${peopleError.message}` }
      }
    }
    revalidatePath('/', 'layout')
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function deleteRole(id: string): Promise<Result> {
  try {
    const { db } = await requireAdminUser()
    const { data: role } = await db.from('app_roles').select('key, name').eq('id', id).maybeSingle()
    if (!role) return { error: 'This role was not found' }
    if (role.key) return { error: `${role.name} is a built-in role and cannot be deleted` }
    const { count } = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('custom_role_id', id)
    if ((count ?? 0) > 0) return { error: `${count} ${count === 1 ? 'person has' : 'people have'} this role. Give them another role first.` }
    const { error } = await db.from('app_roles').delete().eq('id', id)
    if (error) return { error: error.message }
    revalidatePath('/admin')
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

/** Gives a person a role: 'admin', 'manager', 'salesperson', or the id of a role the admin made. */
export async function setPersonRole(personId: string, choice: string): Promise<Result> {
  try {
    const { db, user } = await requireAdminUser()
    if (personId === user.id && choice !== 'admin') return { error: 'You cannot take away your own admin role' }

    if (['admin', 'manager', 'salesperson'].includes(choice)) {
      const { error } = await db.from('profiles').update({ role: choice, custom_role_id: null }).eq('id', personId)
      // Before migration 0025 there is no custom role to clear.
      if (error && isMissingColumnError(error)) {
        const { error: retry } = await db.from('profiles').update({ role: choice }).eq('id', personId)
        return { error: retry?.message ?? null }
      }
      return { error: error?.message ?? null }
    }
    const { data: role, error: roleError } = await db.from('app_roles').select('id, key, base_role').eq('id', choice).maybeSingle()
    if (roleError) return { error: isMissingRelationError(roleError) ? ROLES_SETUP : roleError.message }
    if (!role || role.key) return { error: 'This role was not found' }
    const { error } = await db.from('profiles').update({ role: role.base_role, custom_role_id: role.id }).eq('id', personId)
    return { error: error?.message ?? null }
  } catch (err) {
    return { error: message(err) }
  }
}

// ---------------------------------------------------------------------------
// Orders: departments, stages, alerts
// ---------------------------------------------------------------------------

export interface Department {
  id: string
  name: string
  is_active: boolean
}

export async function getOrderSetup(): Promise<{ departments: Department[]; settings: OrderSettings | null; error: string | null }> {
  try {
    const { db } = await requireAdminUser()
    const { data, error } = await db.from('order_departments').select('id, name, is_active').order('sort_order').order('name')
    if (error) return { departments: [], settings: null, error: isMissingRelationError(error) ? ORDERS_SETUP : error.message }
    return { departments: (data ?? []) as Department[], settings: await getOrderSettings(), error: null }
  } catch (err) {
    return { departments: [], settings: null, error: message(err) }
  }
}

export async function saveDepartment(input: { id?: string; name: string }): Promise<Result> {
  try {
    const { db } = await requireAdminUser()
    const name = input.name.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!name) return { error: 'Type a name for the department' }
    let error
    if (input.id) {
      ;({ error } = await db.from('order_departments').update({ name }).eq('id', input.id))
    } else {
      const { data: last } = await db.from('order_departments').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle()
      ;({ error } = await db.from('order_departments').insert({ name, sort_order: (last?.sort_order ?? 0) + 1 }))
      // One that was removed earlier comes back instead of being refused.
      if (error?.code === '23505') {
        const { data: back } = await db.from('order_departments').update({ is_active: true, name }).ilike('name', name.replace(/[%_\\]/g, '\\$&')).eq('is_active', false).select('id')
        if (back && back.length > 0) error = null
      }
    }
    if (error) return { error: error.code === '23505' ? `There is already a department called "${name}"` : error.message }
    revalidatePath('/orders')
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

/** Orders already sent to the department keep it; it only leaves the drop-down. */
export async function removeDepartment(id: string): Promise<Result> {
  try {
    const { db } = await requireAdminUser()
    const { count } = await db.from('orders').select('id', { count: 'exact', head: true }).eq('department_id', id)
    const { error } = (count ?? 0) > 0
      ? await db.from('order_departments').update({ is_active: false }).eq('id', id)
      : await db.from('order_departments').delete().eq('id', id)
    if (error) return { error: error.message }
    revalidatePath('/orders')
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function saveOrderSettings(input: OrderSettings, renamed: { from: string; to: string }[] = []): Promise<Result> {
  try {
    const { db, user } = await requireAdminUser()
    const current = await getOrderSettings()
    const next = readOrderSettings(input)
    if (next.middleStages.length === 0) return { error: 'Keep at least one stage between "Order Placed" and "Delivered"' }
    if (cleanStages(input.middleStages).length !== input.middleStages.length) return { error: 'Every stage needs its own name' }

    // Orders move along with a renamed stage; a stage in use cannot be removed.
    const renames = renamed.filter((r) => r.from !== r.to && current.middleStages.includes(r.from) && next.middleStages.includes(r.to))
    const gone = current.middleStages.filter((stage) => !next.middleStages.includes(stage) && !renames.some((r) => r.from === stage))
    if (gone.length > 0) {
      const { data: used } = await db.from('orders').select('stage').in('stage', gone).limit(1)
      if (used && used.length > 0) return { error: `Some orders are at the stage "${used[0].stage}". Move them first, or rename the stage instead.` }
    }
    await saveSetting('orders', next, user.id)
    // Through a temporary name, so that swapping two names does not merge them.
    for (const [index, r] of renames.entries()) {
      const { error } = await db.from('orders').update({ stage: `__renaming_${index}` }).eq('stage', r.from)
      if (error) return { error: `The stages were saved, but not on the orders: ${error.message}` }
    }
    for (const [index, r] of renames.entries()) {
      const { error } = await db.from('orders').update({ stage: r.to }).eq('stage', `__renaming_${index}`)
      if (error) return { error: `The stages were saved, but not on the orders: ${error.message}` }
    }
    revalidatePath('/orders')
    revalidatePath('/admin')
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}
