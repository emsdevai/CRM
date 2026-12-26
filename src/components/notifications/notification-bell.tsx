'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  Package,
  Receipt,
  ShieldAlert,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import { cn, formatRelativeTime } from '@/lib/utils'
import { ORDER_UPDATE_ICONS, useOrderAlerts } from '@/components/orders/order-alerts'
import type {
  AppNotification,
  NotificationFeed,
  NotificationKind,
  NotificationSeverity,
} from '@/lib/server/notifications'

const ICONS: Record<NotificationKind, LucideIcon> = {
  delivery_overdue: AlertTriangle,
  delivery_today: Clock,
  delivery_upcoming: Truck,
  delivered: CheckCircle2,
  approval: ShieldAlert,
  payment: IndianRupee,
  quotation_followup: FileText,
  new_invoice: Receipt,
  new_quotation: FileText,
  low_stock: Package,
}

interface BellItem {
  id: string
  severity: NotificationSeverity
  title: string
  body: string
  href: string
  icon: LucideIcon
  /** Set for order updates: the server remembers which were read, on every device. */
  orderUpdate?: { id: string; read: boolean }
}

const SEVERITY_CLS: Record<NotificationSeverity, string> = {
  critical: 'bg-red-50 text-red-600',
  warning: 'bg-amber-50 text-amber-600',
  info: 'bg-zinc-100 text-zinc-500',
}

const REFRESH_MS = 2 * 60 * 1000
const MAX_REMEMBERED = 500

function storageKey(userId: string) {
  return `jb.notifications.read.${userId}`
}

function loadRead(userId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [])
  } catch {
    return new Set()
  }
}

function saveRead(userId: string, ids: Set<string>) {
  try {
    // Keep only the most recent ids so the entry cannot grow without bound
    const trimmed = Array.from(ids).slice(-MAX_REMEMBERED)
    window.localStorage.setItem(storageKey(userId), JSON.stringify(trimmed))
  } catch {
    // Private mode / storage full — read state then lasts for this visit only
  }
}

async function fetchFeed(): Promise<NotificationFeed> {
  const response = await fetch('/api/notifications', { cache: 'no-store' })
  if (!response.ok) throw new Error(`Notifications request failed (${response.status})`)
  return response.json()
}

export function NotificationBell({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<Set<string>>(() => new Set())
  const containerRef = useRef<HTMLDivElement>(null)

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['notifications', userId],
    queryFn: fetchFeed,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
    staleTime: 30 * 1000,
  })

  // localStorage is only available after mount
  useEffect(() => {
    setRead(loadRead(userId))
  }, [userId])

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const { alerts, markRead: markOrdersRead, hideMessages } = useOrderAlerts()
  // What is new on orders comes first, then the rest of the business, then the order updates already read.
  const items = useMemo<BellItem[]>(() => {
    const updates = (alerts?.updates ?? []).slice(0, 20).map((update): BellItem => ({
      id: `order:${update.id}`,
      severity: 'info',
      title: update.text,
      body: formatRelativeTime(update.created_at),
      href: `/orders/${update.order_id}`,
      icon: ORDER_UPDATE_ICONS[update.kind] ?? Package,
      orderUpdate: { id: update.id, read: update.read },
    }))
    return [
      ...updates.filter((item) => !item.orderUpdate?.read),
      ...(data?.items ?? []).map((item: AppNotification): BellItem => ({ ...item, icon: ICONS[item.kind] ?? Bell })),
      ...updates.filter((item) => item.orderUpdate?.read),
    ]
  }, [alerts, data])
  const isRead = useCallback((item: BellItem) => item.orderUpdate?.read ?? read.has(item.id), [read])
  const unread = useMemo(() => items.filter((item) => !isRead(item)), [items, isRead])
  const urgentUnread = unread.some((item) => item.severity === 'critical')

  const markRead = useCallback(
    (list: BellItem[]) => {
      markOrdersRead(list.flatMap((item) => (item.orderUpdate ? [item.orderUpdate.id] : [])))
      const ids = list.filter((item) => !item.orderUpdate).map((item) => item.id)
      setRead((previous) => {
        const next = new Set(previous)
        ids.forEach((id) => next.add(id))
        saveRead(userId, next)
        return next
      })
    },
    [markOrdersRead, userId],
  )

  return (
    <div ref={containerRef} className="sm:relative">
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value)
          if (open) return
          hideMessages()
          void refetch()
        }}
        aria-label={unread.length > 0 ? `Notifications, ${unread.length} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'relative p-2 rounded-lg text-zinc-500 hover:text-zinc-700 hover:bg-zinc-100',
          'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700',
        )}
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        {unread.length > 0 && (
          <span
            className={cn(
              'absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full',
              'flex items-center justify-center text-[10px] font-bold leading-none text-white',
              urgentUnread ? 'bg-red-600' : 'bg-blue-600',
            )}
            aria-hidden="true"
          >
            {unread.length > 99 ? '99+' : unread.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className={cn(
            'absolute inset-x-3 top-full z-50 mt-2 sm:left-auto sm:right-0 sm:w-96',
            'bg-white border border-zinc-200 rounded-xl shadow-xl overflow-hidden',
          )}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100">
            <h2 className="text-sm font-semibold text-zinc-900">
              Notifications
              {unread.length > 0 && (
                <span className="ml-2 text-xs font-normal text-zinc-500">{unread.length} new</span>
              )}
            </h2>
            {unread.length > 0 && (
              <button
                type="button"
                onClick={() => markRead(items)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
            {isLoading ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-400">Loading…</p>
            ) : isError ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-zinc-500">Could not load notifications.</p>
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="mt-2 text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  Try again
                </button>
              </div>
            ) : items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-400">
                You are all caught up.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {items.map((item) => {
                  const Icon = item.icon
                  const isUnread = !isRead(item)
                  return (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        onClick={() => {
                          markRead([item])
                          setOpen(false)
                        }}
                        className={cn(
                          'flex items-start gap-3 px-4 py-3 transition-colors hover:bg-zinc-50',
                          isUnread && 'bg-blue-50/40',
                        )}
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-lg',
                            SEVERITY_CLS[item.severity],
                          )}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              'block text-sm leading-snug text-zinc-900',
                              isUnread ? 'font-semibold' : 'font-medium',
                            )}
                          >
                            {item.title}
                          </span>
                          {item.body && (
                            <span className="mt-0.5 block text-xs text-zinc-500 line-clamp-2">{item.body}</span>
                          )}
                        </span>
                        {isUnread && (
                          <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-blue-600" aria-label="Unread" />
                        )}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-zinc-100 px-4 py-2.5">
            <Link
              href="/deliveries"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              Open deliveries board →
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
