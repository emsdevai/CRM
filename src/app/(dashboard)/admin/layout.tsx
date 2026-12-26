import { requireAdminPage } from '@/lib/server/access'

export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireAdminPage()
  return children
}
