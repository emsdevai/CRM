'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { NAV_ITEMS } from '@/lib/constants'
import { canOpen, tabOfPath } from '@/lib/access'
import { useAccess } from '@/components/providers/app-settings'
import { quotationLabel } from '@/lib/quotation'
import { cn } from '@/lib/utils'
import type { Profile } from '@/lib/types/database'

// ---------------------------------------------------------------------------
// Global search + quick navigation (⌘K / Ctrl+K)
//
// Empty box  → every page the user can open, plus common actions
// Typing     → matching pages first, then leads, customers, products,
//              invoices and quotations
// Keyboard   → ↑ ↓ to move, Enter to open, Esc to close
// ---------------------------------------------------------------------------

type ResultType = 'page' | 'action' | 'lead' | 'customer' | 'product' | 'invoice' | 'quotation'

interface SearchResult {
  key: string
  type: ResultType
  title: string
  subtitle?: string
  href: string
}

const TYPE_LABELS: Record<ResultType, string> = {
  page: 'Go to',
  action: 'Action',
  lead: 'Lead',
  customer: 'Customer',
  product: 'Product',
  invoice: 'Invoice',
  quotation: 'Quotation',
}

const TYPE_COLORS: Record<ResultType, string> = {
  page: 'bg-zinc-100 text-zinc-700',
  action: 'bg-violet-100 text-violet-700',
  lead: 'bg-blue-100 text-blue-700',
  customer: 'bg-emerald-100 text-emerald-700',
  product: 'bg-amber-100 text-amber-700',
  invoice: 'bg-rose-100 text-rose-700',
  quotation: 'bg-sky-100 text-sky-700',
}

const QUICK_ACTIONS: SearchResult[] = [
  { key: 'action-new-quotation', type: 'action', title: 'New quotation', href: '/quotations/new' },
  { key: 'action-scan', type: 'action', title: 'Scan a product & quote', href: '/scan' },
  { key: 'action-overdue', type: 'action', title: 'Overdue deliveries', href: '/deliveries#overdue' },
  { key: 'action-pending-payments', type: 'action', title: 'Pending payments', href: '/invoices?status=Pending' },
]

/**
 * PostgREST's `or=(…)` filter uses , ( ) " \ as syntax and % * as wildcards.
 * Each becomes `_` (match any single character), so typed text can never change
 * the filter, yet "Sharma, R. (Udaipur)" still finds that customer.
 */
function toPattern(input: string): string {
  return `%${input.trim().replace(/[,()%*\\"]/g, '_')}%`
}

type Row = Record<string, any>

export function GlobalSearch({ profile }: { profile: Profile | null }) {
  const router = useRouter()
  const access = useAccess()

  const [query, setQuery] = useState('')
  const [records, setRecords] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestRef = useRef(0)

  const pages = useMemo<SearchResult[]>(
    () =>
      NAV_ITEMS.filter((item) => {
        if (item.adminOnly) return access.role === 'admin'
        const tab = tabOfPath(item.href)
        return tab !== null && canOpen(access, tab)
      }).map((item) => ({
        key: `page-${item.href}`,
        type: 'page' as const,
        title: item.label,
        href: item.href,
      })),
    [access],
  )
  const quickActions = useMemo(
    () => QUICK_ACTIONS.filter((item) => {
      const tab = tabOfPath(item.href.split(/[?#]/)[0])
      return tab === null || canOpen(access, tab)
    }),
    [access],
  )

  const trimmed = query.trim()

  const results = useMemo<SearchResult[]>(() => {
    if (trimmed.length === 0) return [...pages, ...quickActions]
    const needle = trimmed.toLowerCase()
    const shortcuts = [...pages, ...quickActions].filter((item) =>
      item.title.toLowerCase().includes(needle),
    )
    return [...shortcuts, ...records]
  }, [trimmed, pages, quickActions, records])

  // ── ⌘K / Ctrl+K opens the search from anywhere ───────────────────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        setOpen(true)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  // ── Close on outside pointer-down ────────────────────────────────────────
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  // ── Record search (debounced; stale responses are dropped) ───────────────
  const runSearch = useCallback(async (raw: string) => {
    const term = raw.trim()
    const requestId = ++requestRef.current

    if (term.length < 2) {
      setRecords([])
      setSearching(false)
      return
    }

    setSearching(true)
    try {
      const supabase = createClient()
      const pattern = toPattern(term)

      const quotationSearch = async (): Promise<Row[]> => {
        const base = () =>
          supabase
            .from('quotations')
            .select('*, lead:leads(name), customer:customers(name)')
            .order('created_at', { ascending: false })
            .limit(4)
        const numbered = await base().or(`quote_no.ilike.${pattern},title.ilike.${pattern}`)
        if (!numbered.error) return (numbered.data ?? []) as Row[]
        // quote_no is added by migration 0015 — fall back to the title until it has run
        const byTitle = await base().ilike('title', pattern)
        return (byTitle.data ?? []) as Row[]
      }

      const [leadsRes, customersRes, productsRes, invoicesRes, quotations] = await Promise.all([
        supabase
          .from('leads')
          .select('id, name, phone, stage')
          .or(`name.ilike.${pattern},phone.ilike.${pattern}`)
          .limit(4),
        supabase
          .from('customers')
          .select('id, name, phone, city')
          .or(`name.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`)
          .limit(4),
        supabase
          .from('products')
          .select('id, name, sku')
          .or(`name.ilike.${pattern},sku.ilike.${pattern}`)
          .limit(4),
        supabase
          .from('invoices')
          .select('id, invoice_no, customer:customers(name)')
          .ilike('invoice_no', pattern)
          .order('invoice_date', { ascending: false })
          .limit(4),
        quotationSearch(),
      ])

      if (requestId !== requestRef.current) return // a newer search superseded this one

      const combined: SearchResult[] = [
        ...((invoicesRes.data ?? []) as Row[]).map((r) => ({
          key: `invoice-${r.id}`,
          type: 'invoice' as const,
          title: r.invoice_no as string,
          subtitle: r.customer?.name ?? undefined,
          href: `/invoices/${r.id}`,
        })),
        ...quotations.map((r) => ({
          key: `quotation-${r.id}`,
          type: 'quotation' as const,
          title: `${quotationLabel(r as { id: string })}${r.title ? ` — ${r.title}` : ''}`,
          subtitle: r.customer?.name ?? r.lead?.name ?? undefined,
          href: `/quotations/${r.id}`,
        })),
        ...((customersRes.data ?? []) as Row[]).map((r) => ({
          key: `customer-${r.id}`,
          type: 'customer' as const,
          title: r.name ?? '',
          subtitle: [r.phone, r.city].filter(Boolean).join(' · ') || undefined,
          href: `/customers/${r.id}`,
        })),
        ...((leadsRes.data ?? []) as Row[]).map((r) => ({
          key: `lead-${r.id}`,
          type: 'lead' as const,
          title: r.name ?? '',
          subtitle: [r.phone, r.stage].filter(Boolean).join(' · ') || undefined,
          href: `/leads/${r.id}`,
        })),
        ...((productsRes.data ?? []) as Row[]).map((r) => ({
          key: `product-${r.id}`,
          type: 'product' as const,
          title: r.name ?? '',
          subtitle: r.sku ?? undefined,
          href: `/inventory/${r.id}`,
        })),
      ]

      setRecords(combined)
    } catch {
      // Search is a convenience — fail quietly rather than break the top bar
      if (requestId === requestRef.current) setRecords([])
    } finally {
      if (requestId === requestRef.current) setSearching(false)
    }
  }, [])

  function onInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value
    setQuery(value)
    setActiveIndex(0)
    setOpen(true)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => runSearch(value), 250)
  }

  function go(result: SearchResult) {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    requestRef.current += 1
    setQuery('')
    setRecords([])
    setOpen(false)
    setActiveIndex(0)
    inputRef.current?.blur()
    router.push(result.href)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      setOpen(false)
      inputRef.current?.blur()
      return
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true)
      return
    }
    if (results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => (i + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => (i - 1 + results.length) % results.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const target = results[Math.min(activeIndex, results.length - 1)]
      if (target) go(target)
    }
  }

  // Keep the highlighted row in view while arrowing through a long list
  useEffect(() => {
    if (!open) return
    document.getElementById(`global-search-option-${activeIndex}`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const safeIndex = Math.min(activeIndex, Math.max(results.length - 1, 0))

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0 max-w-xl">
      <div
        className={cn(
          'glass flex items-center gap-2 px-3.5 h-10 rounded-full',
          'focus-within:bg-white',
          'focus-within:ring-2 focus-within:ring-blue-700/25',
          'transition-all',
        )}
      >
        <Search className="w-4 h-4 text-zinc-400 flex-shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search or jump to a page"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls="global-search-listbox"
          aria-activedescendant={open && results.length > 0 ? `global-search-option-${safeIndex}` : undefined}
          autoComplete="off"
          value={query}
          onChange={onInputChange}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search or jump to… (⌘K)"
          className="flex-1 min-w-0 bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              if (debounceRef.current) clearTimeout(debounceRef.current)
              requestRef.current += 1
              setQuery('')
              setRecords([])
              setSearching(false)
              setActiveIndex(0)
              inputRef.current?.focus()
            }}
            className="flex-shrink-0 text-zinc-400 hover:text-zinc-600 transition-colors focus-visible:outline-none"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          id="global-search-listbox"
          role="listbox"
          aria-label="Search results"
          className={cn(
            'absolute top-full left-0 right-0 mt-1.5 z-50 max-h-[70vh] overflow-y-auto',
            'bg-white border border-zinc-200 rounded-xl shadow-lg',
          )}
        >
          {results.length > 0 ? (
            <ul>
              {results.map((result, index) => (
                <li
                  key={result.key}
                  id={`global-search-option-${index}`}
                  role="option"
                  aria-selected={index === safeIndex}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => go(result)}
                    onMouseMove={() => setActiveIndex(index)}
                    className={cn(
                      'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors',
                      index === safeIndex ? 'bg-zinc-100' : 'hover:bg-zinc-50',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex items-center justify-center px-1.5 py-0.5 rounded text-xs font-medium flex-shrink-0 min-w-[4.5rem]',
                        TYPE_COLORS[result.type],
                      )}
                    >
                      {TYPE_LABELS[result.type]}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-zinc-800">{result.title}</span>
                    {result.subtitle && (
                      <span className="hidden sm:block max-w-[40%] truncate text-xs text-zinc-500">
                        {result.subtitle}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            !searching && (
              <div className="px-4 py-3 text-sm text-zinc-500">
                No results for &ldquo;{trimmed}&rdquo;
              </div>
            )
          )}
          {searching && <div className="px-4 py-2 text-xs text-zinc-400">Searching…</div>}
          <div className="hidden sm:flex items-center gap-3 border-t border-zinc-100 px-4 py-1.5 text-[11px] text-zinc-400">
            <span>↑ ↓ to move</span>
            <span>Enter to open</span>
            <span>Esc to close</span>
          </div>
        </div>
      )}
    </div>
  )
}
