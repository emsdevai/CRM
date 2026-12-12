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
  LogOut,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn, getInitials } from '@/lib/utils'
import { NAV_ITEMS } from '@/lib/constants'
import { RoleBadge } from '@/components/shared/role-badge'
import { logout } from '@/app/(auth)/login/action'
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

  const filteredNavItems = NAV_ITEMS.filter((item) => {
    if (item.adminOnly && profile?.role !== 'admin') return false
    if (item.managerUp && profile?.role === 'salesperson') return false
    return true
  })

  const userInitials = getInitials(profile?.name)

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          aria-hidden="true"
          onClick={onClose}
        />
      )}

      {/* Sidebar panel */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col',
          'bg-gradient-to-b from-[#3a1d0f] to-[#1f0f07]',
          'transition-transform duration-300 ease-in-out',
          // Desktop: always visible, not fixed
          'lg:static lg:z-auto lg:translate-x-0',
          // Mobile: slide in/out
          isOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Sidebar navigation"
      >
        {/* ── Brand header ───────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-5 py-[18px] border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {/* Logo oval */}
            <div className="flex-shrink-0 w-[60px] h-10 rounded-md overflow-hidden bg-white px-1 py-0.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/jangid-logo.png"
                alt="Jangid — since 1965"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-white font-bold text-sm leading-tight truncate">
                Jangid Brothers
              </p>
              <p className="text-gold-300/90 text-[11px] leading-tight mt-0.5 truncate">
                Since 1965 · CRM
              </p>
            </div>
          </div>

          {/* Close button — mobile only */}
          <button
            type="button"
            onClick={onClose}
            className={cn(
              'lg:hidden flex-shrink-0 p-1.5 rounded-lg',
              'text-slate-400 hover:text-white hover:bg-white/10',
              'transition-colors focus-visible:outline-none',
              'focus-visible:ring-2 focus-visible:ring-gold-300',
            )}
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── Navigation ─────────────────────────────────────────────── */}
        <nav
          className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5"
          aria-label="Main"
        >
          {filteredNavItems.map((item) => {
            const Icon = ICON_MAP[item.icon] ?? LayoutDashboard
            // Dashboard is an exact match; everything else is prefix
            const isActive =
              item.href === '/dashboard'
                ? pathname === '/dashboard'
                : pathname.startsWith(item.href)

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium',
                  'transition-colors focus-visible:outline-none',
                  'focus-visible:ring-2 focus-visible:ring-gold-300',
                  isActive
                    ? 'bg-white/12 text-white'
                    : 'text-orange-100/60 hover:text-white hover:bg-white/8',
                )}
              >
                <Icon
                  size={16}
                  className={cn(
                    'flex-shrink-0',
                    isActive ? 'text-gold-300' : 'text-orange-100/40',
                  )}
                  aria-hidden="true"
                />
                {item.label}
              </Link>
            )
          })}
        </nav>

        {/* ── User section ───────────────────────────────────────────── */}
        <div className="border-t border-white/10 px-3 py-4 flex-shrink-0">
          {/* Avatar + name + role */}
          <div className="flex items-center gap-3 px-2 mb-3">
            <div
              className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center flex-shrink-0"
              aria-hidden="true"
            >
              <span className="text-white text-sm font-semibold leading-none">
                {userInitials}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-white text-sm font-medium leading-tight truncate">
                {profile?.name ?? 'Unknown User'}
              </p>
              {profile?.role && (
                <div className="mt-1">
                  <RoleBadge role={profile.role} />
                </div>
              )}
            </div>
          </div>

          {/* Sign out */}
          <form action={logout}>
            <button
              type="submit"
              className={cn(
                'w-full flex items-center gap-3 px-3 py-2 rounded-lg',
                'text-sm font-medium text-slate-400',
                'hover:text-white hover:bg-white/8',
                'transition-colors focus-visible:outline-none',
                'focus-visible:ring-2 focus-visible:ring-gold-300',
              )}
            >
              <LogOut size={16} className="flex-shrink-0" aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </aside>
    </>
  )
}
