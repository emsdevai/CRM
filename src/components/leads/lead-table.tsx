'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Eye, Phone, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDate, getInitials } from '@/lib/utils'
import { StageBadge } from '@/components/shared/status-badge'
import { EmptyState } from '@/components/shared/empty-state'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { deleteLead, deleteMultipleLeads } from '@/lib/actions/leads'
import type { LeadWithAssignee } from '@/lib/types/database'

interface LeadTableProps {
  leads: LeadWithAssignee[]
  loading?: boolean
  isAdmin?: boolean
  onView?: (id: string) => void
}

// ── Per-row delete button ───────────────────────────────────────────────────
function LeadDeleteButton({ leadId, leadName }: { leadId: string; leadName: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, startTransition] = useTransition()

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteLead(leadId)
      if (result.error) {
        toast.error(result.error)
      } else {
        toast.success(`Lead "${leadName}" deleted`)
        router.refresh()
      }
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 bg-red-50 hover:bg-red-100 rounded-lg transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5" />
        Delete
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete this lead?"
        description={`"${leadName}" and all associated data will be permanently removed. This cannot be undone.`}
        confirmLabel="Delete Lead"
        variant="destructive"
        loading={loading}
        onConfirm={handleDelete}
      />
    </>
  )
}

// ── Bulk delete bar ─────────────────────────────────────────────────────────
function BulkDeleteBar({
  count,
  onDelete,
  onClear,
  loading,
}: {
  count: number
  onDelete: () => void
  onClear: () => void
  loading: boolean
}) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5 bg-blue-50 border-b border-blue-200 rounded-t-xl">
      <span className="text-sm font-medium text-blue-800">
        {count} lead{count !== 1 ? 's' : ''} selected
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClear}
          className="px-3 py-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-800 transition-colors"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {loading ? 'Deleting…' : `Delete ${count}`}
        </button>
      </div>
    </div>
  )
}

export function LeadTable({ leads, loading, isAdmin, onView }: LeadTableProps) {
  const router = useRouter()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkLoading, startBulkTransition] = useTransition()

  const allSelected = leads.length > 0 && selected.size === leads.length
  const someSelected = selected.size > 0 && !allSelected

  function toggleAll() {
    if (allSelected) {
      setSelected(new Set())
    } else {
      setSelected(new Set(leads.map((l) => l.id)))
    }
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function handleBulkDelete() {
    startBulkTransition(async () => {
      const ids = [...selected]
      const result = await deleteMultipleLeads(ids)
      if (result.error) {
        toast.error(result.error)
      } else {
        toast.success(`${result.deleted} lead${result.deleted !== 1 ? 's' : ''} deleted`)
        setSelected(new Set())
        setBulkOpen(false)
        router.refresh()
      }
    })
  }

  // ── Skeleton ──────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
        <div className="divide-y divide-zinc-100">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-4 px-4 py-3.5 animate-pulse"
            >
              <div className="h-4 w-4 bg-zinc-100 rounded flex-shrink-0" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="h-4 w-40 bg-zinc-100 rounded" />
                <div className="h-3 w-28 bg-zinc-100 rounded" />
              </div>
              <div className="h-5 w-20 bg-zinc-100 rounded-md hidden sm:block" />
              <div className="h-4 w-24 bg-zinc-100 rounded hidden md:block" />
              <div className="h-4 w-24 bg-zinc-100 rounded hidden lg:block" />
              <div className="h-4 w-20 bg-zinc-100 rounded hidden sm:block" />
              <div className="h-4 w-16 bg-zinc-100 rounded hidden md:block" />
              <div className="h-7 w-14 bg-zinc-100 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  // ── Empty ─────────────────────────────────────────────────────────────────
  if (leads.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-zinc-200">
        <EmptyState
          icon={Users}
          title="No leads yet"
          description="Add your first lead using the button above to start tracking your pipeline."
        />
      </div>
    )
  }

  // ── Table ─────────────────────────────────────────────────────────────────
  // One column template for the header and every row, with fixed widths for the
  // narrow columns. (Each row used to size its own columns, so nothing lined up.)
  // The checkbox column only exists for admins. Tablets and small laptops get a
  // slimmer table (no Source / Created) so names are not squeezed; wide screens
  // get every column.
  const desktopColumns = isAdmin
    ? 'md:grid-cols-[1.25rem_minmax(0,2fr)_7.5rem_minmax(0,1.2fr)_6.5rem_10rem] xl:grid-cols-[1.25rem_minmax(0,2fr)_7.5rem_minmax(0,1fr)_minmax(0,1.3fr)_6.5rem_5.5rem_10rem]'
    : 'md:grid-cols-[minmax(0,2fr)_7.5rem_minmax(0,1.2fr)_6.5rem_5rem] xl:grid-cols-[minmax(0,2fr)_7.5rem_minmax(0,1fr)_minmax(0,1.3fr)_6.5rem_5.5rem_5rem]'
  const wideOnly = new Set(['Source', 'Created'])

  return (
    <>
      <ConfirmDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        title={`Delete ${selected.size} lead${selected.size !== 1 ? 's' : ''}?`}
        description={`All selected leads and their associated data will be permanently removed. This cannot be undone.`}
        confirmLabel={`Delete ${selected.size} Leads`}
        variant="destructive"
        loading={bulkLoading}
        onConfirm={handleBulkDelete}
      />

      <div className="bg-white rounded-xl border border-zinc-200 overflow-hidden">
        {/* Bulk action bar */}
        {isAdmin && selected.size > 0 && (
          <BulkDeleteBar
            count={selected.size}
            onDelete={() => setBulkOpen(true)}
            onClear={() => setSelected(new Set())}
            loading={bulkLoading}
          />
        )}

        {/* Header row */}
        <div className={`hidden md:grid ${desktopColumns} items-center gap-4 px-4 py-2.5 bg-zinc-50 border-b border-zinc-200`}>
          {/* Select-all checkbox */}
          {isAdmin && (
            <input
              type="checkbox"
              checked={allSelected}
              ref={(el) => { if (el) el.indeterminate = someSelected }}
              onChange={toggleAll}
              className="w-4 h-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
              aria-label="Select all leads"
            />
          )}
          {[
            'Name & Phone',
            'Stage',
            'Source',
            'Assigned To',
            'Est. Value',
            'Created',
            'Actions',
          ].map((col, i) => (
            <span
              key={i}
              className={`text-xs font-semibold text-zinc-500 uppercase tracking-wider ${i === 6 ? 'text-right' : ''} ${wideOnly.has(col) ? 'hidden xl:block' : ''}`}
            >
              {col}
            </span>
          ))}
        </div>

        {/* Data rows */}
        <div className="divide-y divide-zinc-100">
          {leads.map((lead) => {
            const isChecked = selected.has(lead.id)
            return (
              <div
                key={lead.id}
                className={`grid grid-cols-[minmax(0,1fr)_auto] ${desktopColumns} items-center gap-3 md:gap-4 px-4 py-3 hover:bg-zinc-50 transition-colors ${isChecked ? 'bg-blue-50/40' : ''}`}
              >
                {/* Checkbox — desktop only inline, hidden on mobile */}
                {isAdmin && (
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleOne(lead.id)}
                    className="hidden md:block w-4 h-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    aria-label={`Select ${lead.name}`}
                  />
                )}

                {/* Name + Phone (always visible) */}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900 truncate">
                    {lead.name}
                  </p>
                  <p className="text-xs text-zinc-500 flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3 flex-shrink-0" />
                    <span className="truncate">{lead.phone}</span>
                  </p>
                </div>

                {/* Stage badge */}
                <div className="flex items-start justify-end md:justify-start">
                  <StageBadge stage={lead.stage} />
                </div>

                {/* Source */}
                <div className="hidden xl:block min-w-0">
                  <span className="text-sm text-zinc-600 truncate block">
                    {lead.source ?? '—'}
                  </span>
                </div>

                {/* Assigned To */}
                <div className="hidden md:flex items-center gap-2 min-w-0">
                  {lead.assignee ? (
                    <>
                      <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                        {getInitials(lead.assignee.name)}
                      </div>
                      <span className="text-sm text-zinc-600 truncate">
                        {lead.assignee.name ?? lead.assignee.email}
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-zinc-400">Unassigned</span>
                  )}
                </div>

                {/* Estimated Value */}
                <div className="hidden md:block">
                  <span className="text-sm font-medium text-zinc-900 tabular-nums">
                    {lead.estimated_value != null
                      ? formatCurrency(lead.estimated_value)
                      : '—'}
                  </span>
                </div>

                {/* Created date */}
                <div className="hidden xl:block">
                  <span className="text-xs text-zinc-400">
                    {formatDate(lead.created_at)}
                  </span>
                </div>

                {/* View / Delete actions (desktop) */}
                <div className="hidden md:flex justify-end items-center gap-2 col-span-full md:col-span-1">
                  <Link
                    href={`/leads/${lead.id}`}
                    onClick={onView ? () => onView(lead.id) : undefined}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-50 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    View
                  </Link>
                  {isAdmin && (
                    <LeadDeleteButton leadId={lead.id} leadName={lead.name} />
                  )}
                </div>

                {/* Mobile: checkbox row + view + delete */}
                <div className="md:hidden col-span-2 flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2">
                    {isAdmin && (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleOne(lead.id)}
                        className="w-4 h-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        aria-label={`Select ${lead.name}`}
                      />
                    )}
                    <span className="text-xs text-zinc-400">
                      {lead.source ?? ''} · {formatDate(lead.created_at)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/leads/${lead.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-50 transition-colors"
                    >
                      <Eye className="w-3 h-3" />
                      View
                    </Link>
                    {isAdmin && (
                      <LeadDeleteButton leadId={lead.id} leadName={lead.name} />
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Mobile bulk action bar at the bottom */}
        {isAdmin && selected.size > 0 && (
          <div className="md:hidden flex items-center justify-between px-4 py-3 bg-blue-50 border-t border-blue-200">
            <span className="text-sm font-medium text-blue-800">
              {selected.size} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="px-3 py-1.5 text-xs font-medium text-zinc-600"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setBulkOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
