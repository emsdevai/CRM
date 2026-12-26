import 'server-only'

import { sendNotification } from 'web-push'
import type { PushMessage } from '@/lib/push'
import { isMissingRelationError } from '@/lib/server/context'
import { pushKeys } from '@/lib/server/push-keys'
import type { createServiceClient } from '@/lib/server/service-client'

type Db = ReturnType<typeof createServiceClient>

export interface Device {
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
}

// The services want an address they can look up when something is wrong with the messages.
const SITE = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'crm-six-silk.vercel.app'}`
const DAY_SECONDS = 24 * 60 * 60

/** Sends to these devices and forgets the ones that are gone. Never throws. */
export async function sendToDevices(db: Db, devices: Device[], message: PushMessage): Promise<void> {
  const keys = pushKeys()
  if (!keys || devices.length === 0) return
  const payload = JSON.stringify({ ...message, body: message.body.slice(0, 500) })
  const gone: string[] = []
  await Promise.all(devices.map(async ({ endpoint, p256dh, auth }) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, payload, {
        vapidDetails: { subject: SITE, ...keys },
        TTL: DAY_SECONDS, // a phone that was off gets it for a day
        urgency: 'high',
        timeout: 8000,
      })
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) gone.push(endpoint)
      // The address and the message stay out of the log.
      else console.error('[push] not sent', status ?? (err as Error).message)
    }
  }))
  if (gone.length > 0) await db.from('push_subscriptions').delete().in('endpoint', gone)
}

/** Sends to every device of these people. Never throws. */
export async function sendToPeople(db: Db, userIds: string[], message: PushMessage): Promise<void> {
  try {
    if (userIds.length === 0) return
    const { data, error } = await db.from('push_subscriptions').select('user_id, endpoint, p256dh, auth').in('user_id', userIds)
    if (error) {
      if (!isMissingRelationError(error)) console.error('[push] could not read the devices', error.message)
      return
    }
    await sendToDevices(db, (data ?? []) as Device[], message)
  } catch (err) {
    console.error('[push]', (err as Error).message)
  }
}
