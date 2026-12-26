'use server'

// Which devices get order notifications as a banner. The table is only reachable with
// the service key, so every function works on the signed-in person's own rows.

import { canOpen } from '@/lib/access'
import { isPushEndpoint } from '@/lib/push'
import { getCurrentAccess } from '@/lib/server/access'
import { sendToDevices } from '@/lib/server/push'
import { pushKeys } from '@/lib/server/push-keys'
import { createServiceClient } from '@/lib/server/service-client'
import { todayIST } from '@/lib/utils/dates'

const FAILED = 'Could not turn on notifications. Please try again.'
const MAX_DEVICES = 10

async function me(): Promise<string | null> {
  const current = await getCurrentAccess()
  return current && canOpen(current.access, 'orders') ? current.user.id : null
}

/** The key the browser needs (null: not possible yet) and whether this device is already this person's. */
export async function getPushState(endpoint: string | null): Promise<{ key: string | null; mine: boolean } | null> {
  const userId = await me()
  if (!userId) return null
  const keys = pushKeys()
  if (!keys) return { key: null, mine: false }
  const { data, error } = await createServiceClient()
    .from('push_subscriptions').select('user_id').eq('endpoint', isPushEndpoint(endpoint) ? endpoint : '').maybeSingle()
  // Most likely database file 0028 has not been run.
  if (error) return { key: null, mine: false }
  return { key: keys.publicKey, mine: data?.user_id === userId }
}

const isKey = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' && /^[\w-]+={0,2}$/.test(value) && Buffer.from(value, 'base64url').length === bytes

export async function savePushDevice(
  device: { endpoint: string; p256dh: string; auth: string },
  /** Shows a first banner, so the person sees that it works. */
  greet: boolean,
): Promise<{ error: string | null }> {
  const userId = await me()
  if (!userId) return { error: 'Please sign in again.' }
  if (!isPushEndpoint(device?.endpoint) || !isKey(device.p256dh, 65) || !isKey(device.auth, 16)) return { error: 'This browser cannot get notifications.' }
  const { endpoint, p256dh, auth } = device
  const db = createServiceClient()
  // The device belongs to whoever turned it on last, also when several people share it.
  const { error } = await db.from('push_subscriptions')
    .upsert({ user_id: userId, endpoint, p256dh, auth, reminded_on: todayIST(), created_at: new Date().toISOString() }, { onConflict: 'endpoint' })
  if (error) {
    console.error('[push] could not save the device', error.message)
    return { error: FAILED }
  }
  const { data: old } = await db.from('push_subscriptions').select('id').eq('user_id', userId).order('created_at', { ascending: false }).range(MAX_DEVICES, MAX_DEVICES + 50)
  if (old && old.length > 0) await db.from('push_subscriptions').delete().in('id', old.map((row) => row.id))
  if (greet) {
    await sendToDevices(db, [{ user_id: userId, endpoint, p256dh, auth }], {
      title: 'Notifications are on', body: 'New orders, notes and changes will show here.', url: '/orders', tag: 'welcome',
    })
  }
  return { error: null }
}

export async function removePushDevice(endpoint: string): Promise<void> {
  const current = await getCurrentAccess()
  if (!current || !isPushEndpoint(endpoint)) return
  await createServiceClient().from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', current.user.id)
}
