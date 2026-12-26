'use client'

import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Home, Menu } from 'lucide-react'
import { GlobalSearch } from '@/components/layout/global-search'
import { OrderAlertsButton } from '@/components/orders/order-alerts'
import { NotificationBell } from '@/components/notifications/notification-bell'
import { cn, getInitials } from '@/lib/utils'
import type { Profile } from '@/lib/types/database'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
interface TopbarProps {
  profile: Profile | null
  onMenuToggle: () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export function Topbar({ profile, onMenuToggle }: TopbarProps) {
  const router = useRouter()
  const pathname = usePathname()
  // Show back arrow on detail / sub-pages (depth > 1, e.g. /leads/[id], /invoices/[id]/edit)
  const pathDepth = pathname.split('/').filter(Boolean).length
  const isDetailPage = pathDepth > 1

  const userInitials = getInitials(profile?.name)

  return (
    <header className="relative flex h-16 flex-shrink-0 items-center gap-1.5 px-2 sm:gap-3 sm:px-6">
      {/* ── Mobile left controls ─────────────────────────────────────── */}
      <div className="lg:hidden flex items-center flex-shrink-0">
        {/* Back arrow on detail pages, hamburger on top-level */}
        {isDetailPage ? (
          <button
            type="button"
            onClick={() => router.back()}
            className={cn(
              'p-2 rounded-xl',
              'text-zinc-600 hover:text-zinc-900 hover:bg-white/70',
              'transition-colors focus-visible:outline-none',
              'focus-visible:ring-2 focus-visible:ring-blue-700',
            )}
            aria-label="Go back"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onMenuToggle}
            className={cn(
              'p-2 rounded-xl',
              'text-zinc-600 hover:text-zinc-900 hover:bg-white/70',
              'transition-colors focus-visible:outline-none',
              'focus-visible:ring-2 focus-visible:ring-blue-700',
            )}
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
        {/* Home button — always visible on left on mobile */}
        <Link
          href="/dashboard"
          className={cn(
            'p-2 rounded-xl',
            'text-zinc-600 hover:text-zinc-900 hover:bg-white/70',
            'transition-colors focus-visible:outline-none',
            'focus-visible:ring-2 focus-visible:ring-blue-700',
          )}
          aria-label="Go to dashboard"
        >
          <Home className="w-5 h-5" aria-hidden="true" />
        </Link>
      </div>

      {/* ── Global search + quick navigation (⌘K) ────────────────────── */}
      <GlobalSearch profile={profile} />

      {/* ── Right actions ────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 sm:gap-2 ml-auto flex-shrink-0">
        <OrderAlertsButton />
        {profile?.id && <NotificationBell userId={profile.id} />}

        {/* User avatar + name */}
        <div className="flex items-center gap-2.5 sm:pl-1">
          <div
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-800 shadow-[0_6px_14px_-6px_rgb(156_74_26/0.7)] ring-2 ring-white"
            aria-hidden="true"
          >
            <span className="text-white text-xs font-semibold leading-none">
              {userInitials}
            </span>
          </div>
          <span className="hidden sm:block text-sm font-medium text-zinc-700 max-w-[140px] truncate">
            {profile?.name ?? 'User'}
          </span>
        </div>
      </div>
    </header>
  )
}
