'use client'

import { useCallback, useEffect, useState } from 'react'
import { getPushState, removePushDevice, savePushDevice } from '@/lib/actions/push'

/** Order notifications as a banner on this phone or computer.
 *  loading: not known yet · unsupported: this browser cannot · iphone: only after adding the CRM to
 *  the home screen · setup: the database file is missing · blocked: the person said no in the browser */
export type PushState = 'loading' | 'unsupported' | 'iphone' | 'setup' | 'blocked' | 'off' | 'on'

export interface Push {
  state: PushState
  busy: boolean
  /** The message to show, or null when it worked. */
  turnOn: () => Promise<string | null>
  turnOff: () => Promise<void>
}

export const NO_PUSH: Push = { state: 'loading', busy: false, turnOn: async () => null, turnOff: async () => {} }

const wantedKey = (userId: string) => `jb:phone-notifications:${userId}`
const isWanted = (userId: string) => {
  try { return window.localStorage.getItem(wantedKey(userId)) === '1' } catch { return false }
}
const setWanted = (userId: string, wanted: boolean) => {
  try {
    if (wanted) window.localStorage.setItem(wantedKey(userId), '1')
    else window.localStorage.removeItem(wantedKey(userId))
  } catch { /* private window */ }
}

const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const toBase64Url = (buffer: ArrayBuffer | null): string =>
  buffer ? btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : ''
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0))

async function subscribe(registration: ServiceWorkerRegistration, key: string, greet: boolean): Promise<string | null> {
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key) })
  const { error } = await savePushDevice({
    endpoint: subscription.endpoint,
    p256dh: toBase64Url(subscription.getKey('p256dh')),
    auth: toBase64Url(subscription.getKey('auth')),
  }, greet)
  if (error) await subscription.unsubscribe()
  return error
}

export function usePush(userId: string, allowed: boolean): Push {
  const [state, setState] = useState<PushState>('loading')
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState<string | null>(null)

  useEffect(() => {
    if (!allowed) return
    let left = false
    const look = async (): Promise<PushState> => {
      if (!canPush()) return isApplePhone() ? 'iphone' : 'unsupported'
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      const subscription = await registration.pushManager.getSubscription()
      const server = await getPushState(subscription?.endpoint ?? null)
      if (!server) return 'loading'
      if (!server.key) return 'setup'
      if (left) return 'loading'
      setKey(server.key)
      if (Notification.permission === 'denied') return 'blocked'
      const current = subscription !== null && toBase64Url(subscription.options.applicationServerKey) === server.key
      if (subscription && current && server.mine) return 'on'
      // Turned on by someone else who used this device, or with an old key: that one ends here.
      if (subscription) await subscription.unsubscribe()
      // Turned on here before by this person: it comes back without asking again.
      if (Notification.permission !== 'granted' || !(isWanted(userId) || server.mine)) return 'off'
      return (await subscribe(await navigator.serviceWorker.ready, server.key, false)) ? 'off' : 'on'
    }
    // Offline or refused by the browser: nothing is shown, and the next visit tries again.
    look().then((found) => { if (!left) setState(found) }, (err) => console.warn('[push]', err))
    return () => { left = true }
  }, [allowed, userId])

  const turnOn = useCallback(async () => {
    if (!key) return 'Please reload the page and try again.'
    setBusy(true)
    try {
      // First of all: browsers only show their question right after a tap.
      const answer = await Notification.requestPermission()
      if (answer !== 'granted') {
        setState(answer === 'denied' ? 'blocked' : 'off')
        return answer === 'denied' ? null : 'Tap “Allow” when the phone asks, to get notifications.'
      }
      const problem = await subscribe(await navigator.serviceWorker.ready, key, true)
      if (problem) return problem
      setWanted(userId, true)
      setState('on')
      return null
    } catch (err) {
      console.warn('[push]', err)
      return 'This browser did not allow it. Check the internet connection, or try in Chrome.'
    } finally {
      setBusy(false)
    }
  }, [key, userId])

  const turnOff = useCallback(async () => {
    setBusy(true)
    setWanted(userId, false)
    await endPushOnThisDevice()
    setState('off')
    setBusy(false)
  }, [userId])

  return { state, busy, turnOn, turnOff }
}

/** Also on signing out, so the next person on this device does not get these messages. */
export async function endPushOnThisDevice(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return
    const registration = await navigator.serviceWorker.getRegistration('/')
    const subscription = await registration?.pushManager?.getSubscription()
    if (!subscription) return
    // Either one is enough to end it; both, in case one of them fails.
    await Promise.allSettled([removePushDevice(subscription.endpoint), subscription.unsubscribe()])
  } catch (err) {
    console.warn('[push]', err)
  }
}
