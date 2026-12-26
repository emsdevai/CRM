import { cn } from '@/lib/utils'
import type { Role } from '@/lib/types/database'

const ROLE_STYLES: Record<Role, string> = {
  admin:       'bg-purple-100 text-purple-700 ring-purple-300/60',
  manager:     'bg-amber-100 text-amber-700 ring-amber-300/60',
  salesperson: 'bg-sky-100 text-sky-700 ring-sky-300/60',
}

const ROLE_LABELS: Record<Role, string> = {
  admin:       'Admin',
  manager:     'Manager',
  salesperson: 'Salesperson',
}

interface RoleBadgeProps {
  role: Role
  /** The name of a role the admin made; shown instead of the built-in one. */
  name?: string
  className?: string
}

export function RoleBadge({ role, name, className }: RoleBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1',
        ROLE_STYLES[role] ?? 'bg-zinc-100 text-zinc-600 ring-zinc-300/60',
        className,
      )}
    >
      {name ?? ROLE_LABELS[role] ?? role}
    </span>
  )
}
