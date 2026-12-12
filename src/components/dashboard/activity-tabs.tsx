'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { cn, formatCurrency, formatDate, formatRelativeTime, getInitials } from '@/lib/utils'
import { PaymentBadge, StageBadge } from '@/components/shared/status-badge'
import type { LeadStage, PaymentStatus } from '@/lib/types/database'

export interface ActivityLead {
  id: string
  name: string
  phone: string | null
  source: string | null
  stage: LeadStage
  created_at: string
}

export interface ActivityInvoice {
  id: string
  invoice_no: string
  invoice_date: string
  customer: string | null
  grand_total: number
  payment_status: PaymentStatus
}

type Tab = 'leads' | 'invoices'

/** The newest leads and invoices in one card, with a switch between them. */
export function ActivityTabs({ leads, invoices }: { leads: ActivityLead[]; invoices: ActivityInvoice[] }) {
  const [tab, setTab] = useState<Tab>('leads')
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'leads', label: 'New leads', count: leads.length },
    { id: 'invoices', label: 'Invoices', count: invoices.length },
  ]

  return (
    <section className="reveal flex h-full flex-col rounded-3xl border border-zinc-200 bg-white" aria-label="Latest activity">
      <div className="flex items-center justify-between gap-3 px-5 pt-5 sm:px-6">
        {/* The white pill slides under the chosen tab. */}
        <div className="relative grid grid-cols-2 rounded-full bg-zinc-100 p-1" role="tablist">
          <span
            className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-white shadow-[0_2px_8px_-2px_rgb(67_33_15/0.25)] transition-transform duration-300 ease-out"
            style={{ transform: tab === 'leads' ? 'translateX(0)' : 'translateX(100%)' }}
            aria-hidden="true"
          />
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                'relative z-10 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700',
                tab === item.id ? 'text-zinc-900' : 'text-zinc-500 hover:text-zinc-800',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <Link
          href={tab === 'leads' ? '/leads' : '/invoices'}
          className="group flex items-center gap-1 text-sm font-medium text-blue-700 hover:text-blue-800"
        >
          See all
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>

      {/* key restarts the entrance each time the tab changes */}
      <ul key={tab} className="page-in mt-3 flex-1 divide-y divide-zinc-100 px-2 pb-3 sm:px-3" role="tabpanel">
        {tab === 'leads' &&
          leads.map((lead) => (
            <li key={lead.id}>
              <Link
                href={`/leads/${lead.id}`}
                className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
              >
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gradient-to-br from-blue-100 to-blue-50 text-xs font-semibold text-blue-800 ring-1 ring-blue-700/10 transition-transform duration-300 group-hover:scale-110">
                  {getInitials(lead.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-zinc-900">{lead.name}</span>
                  <span className="block truncate text-xs text-zinc-500">
                    {[lead.source, formatRelativeTime(lead.created_at)].filter(Boolean).join(', ')}
                  </span>
                </span>
                <StageBadge stage={lead.stage} />
              </Link>
            </li>
          ))}

        {tab === 'invoices' &&
          invoices.map((invoice) => (
            <li key={invoice.id}>
              <Link
                href={`/invoices/${invoice.id}`}
                className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-zinc-900">{invoice.customer ?? invoice.invoice_no}</span>
                  <span className="block truncate text-xs text-zinc-500">
                    {invoice.invoice_no}, {formatDate(invoice.invoice_date)}
                  </span>
                </span>
                <span className="flex-none text-right">
                  <span className="block font-display text-sm font-semibold tabular-nums text-zinc-900">
                    {formatCurrency(invoice.grand_total)}
                  </span>
                </span>
                <PaymentBadge status={invoice.payment_status} />
              </Link>
            </li>
          ))}

        {((tab === 'leads' && leads.length === 0) || (tab === 'invoices' && invoices.length === 0)) && (
          <li className="px-3 py-10 text-center text-sm text-zinc-400">
            {tab === 'leads' ? 'No leads yet. Add the first one from Leads.' : 'No invoices yet. Convert a quotation to make one.'}
          </li>
        )}
      </ul>
    </section>
  )
}
