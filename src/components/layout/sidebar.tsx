'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard,
  Target,
  FileText,
  Users,
  UserCheck,
  UserCog,
  Package,
  Tag,
  Scan,
  Receipt,
  BarChart3,
  Settings,
  LayoutGrid,
  Truck,
  ClipboardList,
  LogOut,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn, getInitials } from '@/lib/utils'
import { NAV_ITEMS } from '@/lib/constants'
import { canOpen, tabOfPath } from '@/lib/access'
import { useAccess } from '@/components/providers/app-settings'
import { RoleBadge } from '@/components/shared/role-badge'
import { logout } from '@/app/(auth)/login/action'
import { endPushOnThisDevice } from '@/hooks/use-push'
import type { Profile } from '@/lib/types/database'

// ---------------------------------------------------------------------------
// Icon registry — covers every icon string used in NAV_ITEMS
// ---------------------------------------------------------------------------
const ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  Target,
  FileText,
  Users,
  UserCheck,
  UserCog,
  Package,
  Tag,
  Scan,
  Receipt,
  BarChart3,
  Settings,
  LayoutGrid,
  Truck,
  ClipboardList,
}

// The menu reads as four runs — overview, selling, stock, running the business —
// separated by a hairline. A page that is in none of them joins the last run.
const NAV_GROUPS: string[][] = [
  ['/dashboard'],
  ['/leads', '/customers', '/orders', '/quotations', '/invoices', '/deliveries'],
  ['/inventory', '/catalog', '/scan'],
]

function groupOf(href: string): number {
  const index = NAV_GROUPS.findIndex((group) => group.includes(href))
  return index === -1 ? NAV_GROUPS.length : index
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
interface SidebarProps {
  profile: Profile | null
  isOpen: boolean
  onClose: () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export function Sidebar({ profile, isOpen, onClose }: SidebarProps) {
  const pathname = usePathname()
  const access = useAccess()

  const filteredNavItems = NAV_ITEMS.filter((item) => {
    if (item.adminOnly) return access.role === 'admin'
    const tab = tabOfPath(item.href)
    return tab !== null && canOpen(access, tab)
  })

  const userInitials = getInitials(profile?.name)

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#1d0d06]/60 backdrop-blur-sm lg:hidden"
          aria-hidden="true"
          onClick={onClose}
        />
      )}

      {/* Sidebar panel: a slab of dark polished wood, floating on the canvas on a desktop. */}
      <aside
        className={cn(
          'walnut fixed inset-y-0 left-0 z-50 flex w-[17rem] flex-col',
          'shadow-[var(--shadow-float)]',
          'transition-transform duration-300 ease-out',
          'lg:relative lg:z-auto lg:m-3 lg:mr-0 lg:w-64 lg:translate-x-0 lg:rounded-3xl',
          isOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Sidebar navigation"
      >
        {/* ── Brand ──────────────────────────────────────────────────── */}
        <div className="flex flex-shrink-0 items-center justify-between px-4 pb-4 pt-5">
          <Link href="/dashboard" onClick={onClose} className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300">
            <div className="h-11 w-[66px] flex-shrink-0 overflow-hidden rounded-xl bg-white px-1.5 py-1 shadow-[0_6px_16px_-6px_rgb(0_0_0/0.6)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/jangid-logo.png"
                alt="Jangid — since 1965"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-[15px] font-semibold leading-tight tracking-tight text-white">
                Jangid Brothers
              </p>
              <p className="brass-text mt-0.5 truncate text-[11px] font-medium leading-tight">
                Furniture since 1965
              </p>
            </div>
          </Link>

          {/* Close button — mobile only */}
          <button
            type="button"
            onClick={onClose}
            className={cn(
              'flex-shrink-0 rounded-lg p-1.5 lg:hidden',
              'text-white/50 hover:bg-white/10 hover:text-white',
              'transition-colors focus-visible:outline-none',
              'focus-visible:ring-2 focus-visible:ring-gold-300',
            )}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ── Navigation ─────────────────────────────────────────────── */}
        <nav className="flex-1 overflow-y-auto px-3 pb-3 [scrollbar-color:rgb(255_255_255/0.18)_transparent]" aria-label="Main">
          {filteredNavItems.map((item, index) => {
            const Icon = ICON_MAP[item.icon] ?? LayoutDashboard
            // Dashboard is an exact match; everything else is prefix
            const isActive =
              item.href === '/dashboard'
                ? pathname === '/dashboard'
                : pathname.startsWith(item.href)
            const startsGroup =
              index > 0 && groupOf(item.href) !== groupOf(filteredNavItems[index - 1].href)

            return (
              <div key={item.href}>
                {startsGroup && <div className="mx-3 my-2 h-px bg-white/10" aria-hidden="true" />}
                <Link
                  href={item.href}
                  onClick={onClose}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'group relative my-0.5 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium',
                    'transition-colors focus-visible:outline-none',
                    'focus-visible:ring-2 focus-visible:ring-gold-300',
                    isActive
                      ? 'bg-gradient-to-r from-white/[0.16] to-white/[0.05] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_8px_20px_-12px_rgb(0_0_0/0.7)]'
                      : 'text-orange-50/60 hover:bg-white/[0.07] hover:text-white',
                  )}
                >
                  {/* The brass inlay that marks the open page. */}
                  {isActive && (
                    <span
                      className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-gold-300 shadow-[0_0_12px_rgb(224_191_92/0.9)]"
                      aria-hidden="true"
                    />
                  )}
                  <Icon
                    size={17}
                    strokeWidth={isActive ? 2.2 : 1.8}
                    className={cn(
                      'flex-shrink-0 transition-colors',
                      isActive ? 'text-gold-300' : 'text-orange-100/40 group-hover:text-orange-50/80',
                    )}
                    aria-hidden="true"
                  />
                  {item.label}
                </Link>
              </div>
            )
          })}
        </nav>

        {/* ── Who is signed in ───────────────────────────────────────── */}
        <div className="flex-shrink-0 p-3">
          <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]">
            <div
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-gold-200 to-gold-500 text-[13px] font-bold leading-none text-[#2c160b] shadow-[0_4px_12px_-4px_rgb(224_191_92/0.8)]"
              aria-hidden="true"
            >
              {userInitials}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium leading-tight text-white">
                {profile?.name ?? 'Unknown User'}
              </p>
              {profile?.role && (
                <div className="mt-1">
                  <RoleBadge role={profile.role} name={access.roleName} />
                </div>
              )}
            </div>

            <form
              action={async () => {
                // Not longer than two seconds: signing out must work on a bad connection too.
                await Promise.race([endPushOnThisDevice(), new Promise((resolve) => setTimeout(resolve, 2000))])
                await logout()
              }}
            >
              <button
                type="submit"
                title="Sign out"
                aria-label="Sign out"
                className={cn(
                  'flex h-9 w-9 items-center justify-center rounded-xl',
                  'text-white/50 hover:bg-white/10 hover:text-white',
                  'transition-colors focus-visible:outline-none',
                  'focus-visible:ring-2 focus-visible:ring-gold-300',
                )}
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      </aside>
    </>
  )
}
