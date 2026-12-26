import { type ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface BreadcrumbItem {
  label: string
  href?: string
}

interface PageHeaderProps {
  title: string
  description?: string
  actions?: ReactNode
  breadcrumb?: BreadcrumbItem[]
  className?: string
  /** Many actions: keep them on their own row under the title on every screen. */
  actionsBelow?: boolean
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  className,
  actionsBelow = false,
}: PageHeaderProps) {
  return (
    <div className={cn('mb-6', className)}>
      {/* Breadcrumbs */}
      {breadcrumb && breadcrumb.length > 0 && (
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1 mb-2"
        >
          {breadcrumb.map((item, index) => (
            <span key={index} className="flex items-center gap-1">
              {index > 0 && (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400 flex-shrink-0" />
              )}
              {item.href ? (
                <Link
                  href={item.href}
                  className="text-xs text-zinc-500 hover:text-zinc-700 transition-colors"
                >
                  {item.label}
                </Link>
              ) : (
                <span className="text-xs text-zinc-400">{item.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}

      {/* Title row */}
      {/* On a phone the actions sit under the title and wrap, instead of squeezing it. */}
      <div className={cn('flex flex-col gap-3', !actionsBelow && 'sm:flex-row sm:items-start sm:justify-between sm:gap-4')}>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 leading-tight break-words sm:truncate sm:text-[1.75rem]">
            {title}
          </h1>
          {description && (
            <p className="mt-1 text-sm text-zinc-500 leading-relaxed">
              {description}
            </p>
          )}
        </div>

        {actions && (
          <div className={cn('flex flex-wrap items-center gap-2', !actionsBelow && 'sm:flex-shrink-0 sm:justify-end')}>
            {actions}
          </div>
        )}
      </div>
    </div>
  )
}
