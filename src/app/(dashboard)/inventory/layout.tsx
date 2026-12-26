import { requireTab } from '@/lib/server/access'

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireTab('inventory')
  return children
}
