'use client'

import { useState } from 'react'
import { PhoneTableLabels } from '@/components/shared/phone-table-labels'
import { Sidebar } from '@/components/layout/sidebar'
import { Topbar } from '@/components/layout/topbar'
import { OrderAlertsProvider } from '@/components/orders/order-alerts'
import { ChatWidget } from '@/components/chat/chat-widget'
import type { Profile } from '@/lib/types/database'

interface DashboardShellProps {
  profile: Profile
  children: React.ReactNode
}

export function DashboardShell({ profile, children }: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <OrderAlertsProvider userId={profile.id}>
    <div className="app-canvas flex h-dvh overflow-hidden">
      <Sidebar
        profile={profile}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <Topbar
          profile={profile}
          onMenuToggle={() => setSidebarOpen((prev) => !prev)}
        />
        <main className="flex-1 overflow-y-auto overflow-x-hidden px-4 pb-24 pt-2 sm:px-6 sm:pb-24 sm:pt-3" style={{ scrollbarGutter: 'stable' }}>{children}</main>
      </div>

      <ChatWidget userName={profile.name} />
      <PhoneTableLabels />
    </div>
    </OrderAlertsProvider>
  )
}
