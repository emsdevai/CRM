import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import type { Profile } from '@/lib/types/database'
import { AppSettingsProvider } from '@/components/providers/app-settings'
import { accessFor } from '@/lib/access'
import { DEFAULT_LISTS } from '@/lib/lists'
import { getCurrentAccess } from '@/lib/server/access'
import { getLists } from '@/lib/server/lists'

// Demo profile used when NEXT_PUBLIC_DEMO_MODE=true
const DEMO_PROFILE: Profile = {
  id: 'demo-admin-id',
  name: 'Prashant Hinger',
  email: 'admin@jangirbros.com',
  role: 'admin',
  manager_id: null,
  phone: '+91 98765 43210',
  annual_target: 5000000,
  max_discount_pct: null,
  avatar_url: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // DEMO MODE: skip Supabase entirely, render with mock admin profile
  if (process.env.NEXT_PUBLIC_DEMO_MODE === 'true') {
    return (
      <AppSettingsProvider access={accessFor(DEMO_PROFILE, null)} lists={DEFAULT_LISTS}>
        <DashboardShell profile={DEMO_PROFILE}>{children}</DashboardShell>
      </AppSettingsProvider>
    )
  }

  // ── Auth guard + profile ──────────────────────────────────────────────────
  // Shared with the page and its data helpers: one check and one profile read
  // per request.
  const [current, lists] = await Promise.all([getCurrentAccess(), getLists()])

  if (!current) {
    redirect('/login')
  }

  return (
    <AppSettingsProvider access={current.access} lists={lists}>
      <DashboardShell profile={current.profile}>{children}</DashboardShell>
    </AppSettingsProvider>
  )
}
