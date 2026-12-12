import { cn } from '@/lib/utils'
import type { LeadStage, QuotationStage, PaymentStatus } from '@/lib/types/database'

// A pill with a dot of its own colour in front of the word.
const BADGE =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 before:h-1.5 before:w-1.5 before:flex-none before:rounded-full before:bg-current before:opacity-70 before:content-['']"

// ─── Lead stage badge ──────────────────────────────────────────────────────

const STAGE_STYLES: Record<LeadStage, string> = {
  New:             'bg-slate-100  text-slate-700  ring-slate-600/15',
  Contacted:       'bg-sky-50   text-sky-700   ring-sky-600/15',
  Qualified:       'bg-violet-50 text-violet-700 ring-violet-600/15',
  'Quotation Sent':'bg-amber-50  text-amber-700  ring-amber-600/15',
  Negotiation:     'bg-orange-50 text-orange-700 ring-orange-600/15',
  Won:             'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  Lost:            'bg-red-50    text-red-700    ring-red-600/15',
}

interface StageBadgeProps {
  stage: LeadStage
  className?: string
}

export function StageBadge({ stage, className }: StageBadgeProps) {
  return (
    <span
      className={cn(
        BADGE,
        STAGE_STYLES[stage] ?? 'bg-zinc-100 text-zinc-600 ring-zinc-300/50',
        className,
      )}
    >
      {stage}
    </span>
  )
}

// ─── Quotation stage badge ─────────────────────────────────────────────────

const QUOTATION_STAGE_STYLES: Record<QuotationStage, string> = {
  Draft:             'bg-slate-100   text-slate-700   ring-slate-600/15',
  'Pending Approval':'bg-yellow-50  text-yellow-700  ring-yellow-600/15',
  Sent:              'bg-sky-50    text-sky-700    ring-sky-600/15',
  Converted:         'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  Rejected:          'bg-red-50     text-red-700     ring-red-600/15',
}

interface QuotationStageBadgeProps {
  stage: QuotationStage
  className?: string
}

export function QuotationStageBadge({ stage, className }: QuotationStageBadgeProps) {
  return (
    <span
      className={cn(
        BADGE,
        QUOTATION_STAGE_STYLES[stage] ?? 'bg-zinc-100 text-zinc-600 ring-zinc-300/50',
        className,
      )}
    >
      {stage}
    </span>
  )
}

// ─── Payment status badge ──────────────────────────────────────────────────

const PAYMENT_STYLES: Record<PaymentStatus, string> = {
  Pending:         'bg-amber-50  text-amber-700  ring-amber-600/15',
  'Partially Paid':'bg-sky-50   text-sky-700   ring-sky-600/15',
  Paid:            'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
}

interface PaymentBadgeProps {
  status: PaymentStatus
  className?: string
}

export function PaymentBadge({ status, className }: PaymentBadgeProps) {
  return (
    <span
      className={cn(
        BADGE,
        PAYMENT_STYLES[status] ?? 'bg-zinc-100 text-zinc-600 ring-zinc-300/50',
        className,
      )}
    >
      {status}
    </span>
  )
}

// ─── Generic text badge ────────────────────────────────────────────────────

interface GenericBadgeProps {
  label: string
  className?: string
}

export function GenericBadge({ label, className }: GenericBadgeProps) {
  return (
    <span
      className={cn(
        BADGE,
        'bg-zinc-100 text-zinc-700 ring-zinc-300/50',
        className,
      )}
    >
      {label}
    </span>
  )
}
