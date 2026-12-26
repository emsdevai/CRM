'use client'

import { useState, useSyncExternalStore } from 'react'
import { BellRing, Share, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Push } from '@/hooks/use-push'
import { useAccess } from '@/components/providers/app-settings'
import { cn } from '@/lib/utils'

const HIDDEN_KEY = 'jb:phone-notifications-hidden'
const isHidden = () => {
  try { return window.localStorage.getItem(HIDDEN_KEY) === '1' } catch { return false }
}
const nothing = () => () => {}

/** Turns the banners on and off. `card`: the offer on the page, which goes away once
 *  answered; `row`: the switch in the notifications window, always there. */
export function PhoneNotifications({ push, place }: { push: Push; place: 'card' | 'row' }) {
  const { role } = useAccess()
  const [closed, setClosed] = useState(false)
  const hidden = useSyncExternalStore(nothing, isHidden, () => true)
  const { state, busy } = push

  if (state === 'loading' || state === 'unsupported') return null
  if (state === 'setup' && role !== 'admin') return null
  if (place === 'card' && (closed || hidden || (state !== 'off' && state !== 'iphone'))) return null

  const turnOn = async () => {
    const problem = await push.turnOn()
    if (problem) toast.error(problem)
  }
  const hide = () => {
    setClosed(true)
    try { window.localStorage.setItem(HIDDEN_KEY, '1') } catch { /* private window: back after a reload */ }
  }

  return (
    <section className={cn('flex items-start gap-3 rounded-xl border p-3 text-sm', state === 'on' ? 'border-zinc-200 bg-white' : 'border-blue-200 bg-blue-50')} aria-label="Phone notifications">
      <BellRing className={cn('mt-0.5 h-4 w-4 flex-none', state === 'on' ? 'text-emerald-600' : 'text-blue-700')} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-zinc-800">
        {state === 'on' && <p>Notifications show on this device, also when the CRM is closed.</p>}
        {state === 'off' && <p><span className="font-medium text-zinc-900">Get order notifications on this device,</span> like WhatsApp messages, also when the CRM is closed.</p>}
        {state === 'blocked' && <p>Notifications are blocked for the CRM. Allow them in the settings of your phone or browser (Notifications → Jangid CRM or this web address), then open the CRM again.</p>}
        {state === 'setup' && <p>Phone notifications are not ready yet: database file 0028 has to be run in Supabase first.</p>}
        {state === 'iphone' && (
          <>
            <p className="font-medium text-zinc-900">Get order notifications on this iPhone, like WhatsApp messages</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4">
              <li>In Safari, tap Share <Share className="inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" /> and then “Add to Home Screen”.</li>
              <li>Open the CRM from its new icon and sign in.</li>
              <li>Open Orders and tap “Turn on”.</li>
            </ol>
          </>
        )}
        {state === 'off' && (
          <button type="button" onClick={turnOn} disabled={busy} className="mt-2 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
            {busy ? 'Turning on…' : 'Turn on'}
          </button>
        )}
        {state === 'on' && (
          <button type="button" onClick={() => void push.turnOff()} disabled={busy} className="mt-1 text-xs font-medium text-zinc-500 underline hover:text-zinc-800 disabled:opacity-60">
            Turn off
          </button>
        )}
      </div>
      {place === 'card' && (
        <button type="button" onClick={hide} className="-m-1 rounded-lg p-1.5 text-zinc-400 hover:bg-white/70 hover:text-zinc-700" aria-label="Not now" title="Not now"><X className="h-4 w-4" /></button>
      )}
    </section>
  )
}
