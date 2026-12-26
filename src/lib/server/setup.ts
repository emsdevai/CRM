import 'server-only'

import { revalidatePath } from 'next/cache'
import { cache } from 'react'
import { getCurrentUserProfile } from '@/lib/server/context'
import { createServiceClient } from '@/lib/server/service-client'
import { changeLists, cleanName, readLists, type ListChange, type Lists } from '@/lib/lists'
import { readOrderSettings, type OrderSettings } from '@/lib/orders'

/** For anything only an admin may change. Throws the message to show. */
export async function requireAdminUser() {
  const { user, profile } = await getCurrentUserProfile()
  if (!user || !profile) throw new Error('Unauthorized')
  if (profile.role !== 'admin') throw new Error('Only an admin can change this')
  return { user, profile, db: createServiceClient() }
}

export async function saveSetting(key: string, value: unknown, userId: string): Promise<void> {
  const { error } = await createServiceClient()
    .from('business_settings')
    .upsert({ key, value, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

async function readSetting(key: string): Promise<unknown> {
  const { data, error } = await createServiceClient().from('business_settings').select('value').eq('key', key).maybeSingle()
  if (error) throw new Error(error.message)
  return data?.value
}

export const getOrderSettings = cache(async (): Promise<OrderSettings> => readOrderSettings(await readSetting('orders')))

/**
 * One change to the drop-down lists, by the Admin screen or the assistant.
 * A renamed entry is renamed on the records that use it as well. Removing an
 * entry only takes it out of the drop-downs; records keep what they have.
 */
export async function applyListChange(change: ListChange): Promise<Lists> {
  const { user, db } = await requireAdminUser()
  const current = readLists(await readSetting('lists'))
  const result = changeLists(current, change)
  if (result.error !== undefined) throw new Error(result.error)

  await saveSetting('lists', result.lists, user.id)
  if (change.action === 'rename') await renameOnRecords(db, current, change)

  // The lists are read by the layout, so every page inside it can show them.
  revalidatePath('/', 'layout')
  return result.lists
}

type Db = ReturnType<typeof createServiceClient>

async function renameOnRecords(db: Db, before: Lists, change: Extract<ListChange, { action: 'rename' }>): Promise<void> {
  const to = cleanName(change.newName)
  // Records hold the name exactly as it was in the list, whatever capitals were typed now.
  const exact = (names: string[], typed: string) => names.find((name) => name.toLowerCase() === cleanName(typed).toLowerCase()) ?? typed
  const run = async (query: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await query
    if (error) throw new Error(`The list was renamed, but not every record: ${error.message}`)
  }

  if (change.kind === 'category') {
    const from = exact(before.categories.map((c) => c.name), change.name)
    await run(db.from('products').update({ category: to }).eq('category', from))
    await run(db.from('offers').update({ category: to }).eq('category', from))
    // Leads keep a list of categories, so each one is rewritten.
    for (;;) {
      const { data, error } = await db.from('leads').select('id, interested_categories').contains('interested_categories', [from]).limit(500)
      if (error) throw new Error(`The list was renamed, but not on the leads: ${error.message}`)
      if (!data || data.length === 0) break
      for (const lead of data) {
        const names = ((lead.interested_categories ?? []) as string[]).map((name) => (name === from ? to : name))
        await run(db.from('leads').update({ interested_categories: [...new Set(names)] }).eq('id', lead.id))
      }
    }
    return
  }
  if (change.kind === 'subcategory') {
    const category = before.categories.find((c) => c.name.toLowerCase() === cleanName(change.category).toLowerCase())
    if (!category) return
    const from = exact(category.subcategories, change.name)
    await run(db.from('products').update({ subcategory: to }).eq('category', category.name).eq('subcategory', from))
    await run(db.from('offers').update({ subcategory: to }).eq('category', category.name).eq('subcategory', from))
    return
  }
  if (change.kind === 'material') {
    const from = exact(before.materials, change.name)
    await run(db.from('products').update({ family: to }).eq('family', from))
    await run(db.from('offers').update({ family: to }).eq('family', from))
    return
  }
  if (change.kind === 'product_type') {
    await run(db.from('products').update({ type: to }).eq('type', exact(before.productTypes, change.name)))
    return
  }
  await run(db.from('leads').update({ source: to }).eq('source', exact(before.leadSources, change.name)))
}
