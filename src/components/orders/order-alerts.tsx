'use client'

// Order notifications, apart from the general bell: a button in the top bar with
// the list, a window that opens by itself after signing in, and a card on the
// dashboard and the Orders page. The admin decides who is told, how many days
// ahead, and where it shows (Admin → Orders).

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import * as Dialog from '@radix-ui/react-dialog'
import { toast } from 'sonner'
import { AlarmClock, ArrowRight, CalendarDays, ClipboardList, IndianRupee, MessageSquare, Pencil, UserPlus, X, type LucideIcon } from 'lucide-react'
import { ALERTS_SHOWN_KEY } from '@/lib/orders'
import { markOrderUpdatesRead, type OrderAlerts } from '@/lib/actions/orders'
import { useCanOpen } from '@/components/providers/app-settings'
import { PhoneNotifications } from '@/components/orders/phone-notifications'
import { NO_PUSH, usePush, type Push } from '@/hooks/use-push'
import { cn, formatRelativeTime } from '@/lib/utils'
import { todayIST } from '@/lib/utils/dates'

const REFRESH_MS = 60_000

export const ORDER_UPDATE_ICONS: Record<string, LucideIcon> = {
  new_order: ClipboardList, note: MessageSquare, stage: ArrowRight, dates: CalendarDays, edit: Pencil, assigned: UserPlus, payment: IndianRupee,
}

interface AlertsState {
  alerts: OrderAlerts | null
  open: boolean
  setOpen: (open: boolean) => void
  markRead: (ids: string[]) => void
  /** Takes the small messages away, for when a list with the same updates opens under them. */
  hideMessages: () => void
  /** Banners on this phone or computer, also when the CRM is closed. */
  push: Push
}

const AlertsContext = createContext<AlertsState>({ alerts: null, open: false, setOpen: () => {}, markRead: () => {}, hideMessages: () => {}, push: NO_PUSH })

/** For the bell, which lists the order updates with everything else. */
export const useOrderAlerts = () => useContext(AlertsContext)

export function OrderAlertsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const allowed = useCanOpen('orders')
  const pathname = usePathname()
  const [alerts, setAlerts] = useState<OrderAlerts | null>(null)
  const [open, setOpenState] = useState(false)
  const router = useRouter()
  const push = usePush(userId, allowed)
  // Updates already on this screen; null until the first answer, which the window at sign-in shows.
  const seen = useRef<Set<string> | null>(null)
  const windowOpen = useRef(false)
  const messages = useRef<(string | number)[]>([])

  const markRead = useCallback((ids: string[]) => {
    if (ids.length === 0) return
    setAlerts((current) => current && { ...current, updates: current.updates.map((u) => (ids.includes(u.id) ? { ...u, read: true } : u)) })
    void markOrderUpdatesRead(ids)
  }, [])

  const hideMessages = useCallback(() => {
    for (const id of messages.current.splice(0)) toast.dismiss(id)
  }, [])
  useEffect(() => {
    windowOpen.current = open
    if (open) hideMessages()
  }, [hideMessages, open])

  const load = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    try {
      const response = await fetch('/api/orders/alerts', { cache: 'no-store' })
      const next = response.ok ? ((await response.json()) as OrderAlerts | null) : null
      if (!next) return
      setAlerts(next)
      const fresh = seen.current ? next.updates.filter((update) => !update.read && !seen.current!.has(update.id)) : []
      seen.current = new Set(next.updates.map((update) => update.id))
      if (fresh.length === 0) return
      router.refresh() // the list or the order on the screen shows it too
      if (windowOpen.current) return // it is in the window already
      // One message for many at once, so the screen is never covered.
      if (fresh.length > 3) {
        messages.current.push(toast.info(`${fresh.length} new order updates`, { duration: 12_000, action: { label: 'See all', onClick: () => setOpenState(true) } }))
      } else {
        for (const update of fresh.reverse()) {
          messages.current.push(toast.info(update.text, { duration: 12_000, action: { label: 'Open', onClick: () => { markRead([update.id]); router.push(`/orders/${update.order_id}`) } } }))
        }
      }
    } catch {
      // offline for a moment: the next round tries again
    }
  }, [markRead, router])

  useEffect(() => {
    if (!allowed) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches; the state is set when the answer arrives
    void load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', load)
    // A banner just arrived on this device: the page shows it at once too.
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined
    worker?.addEventListener('message', load)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
      worker?.removeEventListener('message', load)
    }
  }, [allowed, load])

  // ── Opening by itself: once after signing in and once on opening Orders, each day.
  //    More often would interrupt people while they work; the button shows the rest.
  const onOrders = pathname === '/orders'
  useEffect(() => {
    if (!alerts || open) return
    const place = onOrders && alerts.popupOnOrders ? 'orders' : alerts.popupOnLogin ? 'login' : null
    if (!place) return
    const key = (name: string) => `${ALERTS_SHOWN_KEY}${name}:${userId}`
    try {
      if (window.sessionStorage.getItem(key(place)) === todayIST()) return
      window.sessionStorage.setItem(key(place), todayIST())
      if (place === 'orders') window.sessionStorage.setItem(key('login'), todayIST())
    } catch {
      return // storage blocked: without a memory it would open again and again
    }
    // Only for what was waiting. With nothing waiting the turn is used up all the same:
    // what arrives later comes as a message, not as a window in the middle of work.
    if (alerts.reminders.length === 0 && !alerts.updates.some((u) => !u.read)) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depends on what the browser remembers
    setOpenState(true)
  }, [alerts, onOrders, open, userId])

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next)
    // Closing the window means the updates in it were seen.
    if (!next) markRead(alerts?.updates.filter((u) => !u.read).map((u) => u.id) ?? [])
  }, [alerts, markRead])

  return (
    <AlertsContext.Provider value={{ alerts, open, setOpen, markRead, hideMessages, push }}>
      {children}
      {allowed && <AlertsWindow alerts={alerts} open={open} setOpen={setOpen} push={push} />}
    </AlertsContext.Provider>
  )
}

/** The button in the top bar. */
export function OrderAlertsButton() {
  const { alerts, setOpen } = useContext(AlertsContext)
  if (!useCanOpen('orders')) return null
  const count = (alerts?.reminders.length ?? 0) + (alerts?.updates.filter((u) => !u.read).length ?? 0)
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="relative rounded-xl p-2 text-zinc-600 transition-colors hover:bg-white/70 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
      aria-label={count > 0 ? `Order notifications, ${count} new` : 'Order notifications'}
      title="Order notifications"
    >
      <ClipboardList className="h-5 w-5" aria-hidden="true" />
      {count > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  )
}

function Reminder({ reminder, onOpen }: { reminder: OrderAlerts['reminders'][number]; onOpen?: () => void }) {
  return (
    <Link href={`/orders/${reminder.order_id}`} onClick={onOpen} className={cn('flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm', reminder.days < 0 ? 'border-red-200 bg-red-50 text-red-900 hover:bg-red-100' : 'border-amber-200 bg-amber-50 text-amber-950 hover:bg-amber-100')}>
      <AlarmClock className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
      {reminder.title}
    </Link>
  )
}

function Update({ update, onOpen }: { update: OrderAlerts['updates'][number]; onOpen: () => void }) {
  const Icon = ORDER_UPDATE_ICONS[update.kind] ?? ClipboardList
  return (
    <Link href={`/orders/${update.order_id}`} onClick={onOpen} className={cn('flex items-start gap-2.5 rounded-lg px-3 py-2 text-sm', update.read ? 'text-zinc-500 hover:bg-zinc-50' : 'bg-blue-50 text-zinc-900 hover:bg-blue-100')}>
      <Icon className="mt-0.5 h-4 w-4 flex-none text-zinc-400" aria-hidden="true" />
      <span className="min-w-0"><span className="block break-words">{update.text}</span><span className="text-xs text-zinc-500">{formatRelativeTime(update.created_at)}</span></span>
    </Link>
  )
}

function AlertsWindow({ alerts, open, setOpen, push }: { alerts: OrderAlerts | null; open: boolean; setOpen: (open: boolean) => void; push: Push }) {
  const close = () => setOpen(false)
  const nothing = !alerts || (alerts.reminders.length === 0 && alerts.updates.length === 0)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl bg-white shadow-xl sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:max-h-[calc(100dvh-2rem)] sm:w-[26rem] sm:rounded-2xl">
          <div className="flex items-start justify-between border-b border-zinc-100 p-4">
            <div>
              <Dialog.Title className="text-base font-semibold text-zinc-900">Order notifications</Dialog.Title>
              <Dialog.Description className="text-xs text-zinc-500">New orders, notes and changes, and delivery dates coming up</Dialog.Description>
            </div>
            <Dialog.Close className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100" aria-label="Close"><X className="h-4 w-4" /></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <PhoneNotifications push={push} place="row" />
            {nothing && <p className="py-8 text-center text-sm text-zinc-500">Nothing needs your attention.</p>}
            {alerts && alerts.updates.length > 0 && (
              <section className="space-y-1">
                <h3 className="mb-2 text-xs font-semibold text-zinc-500">New orders, notes and changes</h3>
                {alerts.updates.map((update) => <Update key={update.id} update={update} onOpen={close} />)}
              </section>
            )}
            {alerts && alerts.reminders.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-zinc-500">Delivery dates</h3>
                {alerts.reminders.map((reminder) => <Reminder key={reminder.id} reminder={reminder} onOpen={close} />)}
              </section>
            )}
          </div>
          <div className="border-t border-zinc-100 p-3 text-center">
            <Link href="/orders" onClick={close} className="text-sm font-medium text-blue-700 hover:underline">Open orders</Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** What is new on orders and the most urgent delivery dates, on the dashboard and on the Orders page. */
export function OrderAlertsCard({ place }: { place: 'dashboard' | 'orders' }) {
  const { alerts, setOpen, markRead, push } = useContext(AlertsContext)
  const offer = <PhoneNotifications push={push} place="card" />
  if (!alerts || (place === 'dashboard' && !alerts.showOnDashboard)) return offer
  const unread = alerts.updates.filter((update) => !update.read)
  if (alerts.reminders.length === 0 && unread.length === 0) return offer
  const all = (count: number) => (
    <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-blue-700 hover:underline">See all ({count})</button>
  )
  return (
    <>
    {offer}
    <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4">
      {unread.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">New on orders</h2>
            {all(unread.length)}
          </div>
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {unread.slice(0, 4).map((update) => <Update key={update.id} update={update} onOpen={() => markRead([update.id])} />)}
          </div>
        </div>
      )}
      {alerts.reminders.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">Orders to deliver soon</h2>
            {all(alerts.reminders.length)}
          </div>
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {alerts.reminders.slice(0, 4).map((reminder) => <Reminder key={reminder.id} reminder={reminder} />)}
          </div>
        </div>
      )}
    </section>
    </>
  )
}
