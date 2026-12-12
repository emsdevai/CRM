'use client'

import { useState, useTransition } from 'react'
import { Check, Pencil, RotateCcw, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { updateMonthlyCogsOverride } from '@/lib/actions/analytics'
import type { MonthlyFinancialRow } from '@/lib/actions/analytics'

function formatCurrency(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n)
}

// ── Editable COGS cell ──────────────────────────────────────────────────────
function CogsCellEditor({
  row,
}: {
  row: MonthlyFinancialRow
}) {
  const [editing, setEditing]     = useState(false)
  const [value, setValue]         = useState(String(row.cogs))
  const [isPending, startTransition] = useTransition()

  function startEdit() {
    setValue(String(row.cogs))
    setEditing(true)
  }

  function cancel() {
    setValue(String(row.cogs))
    setEditing(false)
  }

  function save() {
    const parsed = parseFloat(value)
    if (isNaN(parsed) || parsed < 0) {
      toast.error('Enter a valid positive number')
      return
    }
    startTransition(async () => {
      const { error } = await updateMonthlyCogsOverride(row.month, Math.round(parsed))
      if (error) {
        toast.error(error)
      } else {
        toast.success(`COGS updated for ${row.monthLabel}`)
        setEditing(false)
      }
    })
  }

  function reset() {
    startTransition(async () => {
      const { error } = await updateMonthlyCogsOverride(row.month, null)
      if (error) {
        toast.error(error)
      } else {
        toast.success(`COGS reset to computed for ${row.monthLabel}`)
        setEditing(false)
      }
    })
  }

  if (editing) {
    return (
      <div className="flex items-center justify-end gap-1">
        <span className="text-xs text-zinc-400 mr-0.5">₹</span>
        <input
          type="text"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') cancel()
          }}
          autoFocus
          className="w-28 text-right text-sm border border-blue-400 rounded-md px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-500/20 tabular-nums"
        />
        <button
          type="button"
          onClick={save}
          disabled={isPending}
          title="Save"
          className="p-1 rounded text-emerald-600 hover:bg-emerald-50 transition-colors disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={cancel}
          title="Cancel"
          className="p-1 rounded text-zinc-400 hover:bg-zinc-100 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-end gap-1 group">
      <span className={cn('text-sm tabular-nums', row.cogs > 0 ? 'text-red-600' : 'text-zinc-300')}>
        {row.cogs > 0 ? formatCurrency(row.cogs) : '—'}
        {row.cogsIsOverride && (
          <span title="Manually overridden" className="ml-1 text-[10px] text-amber-500 font-medium">✎</span>
        )}
      </span>
      <button
        type="button"
        onClick={startEdit}
        title="Edit COGS"
        className="p-1 rounded text-zinc-300 hover:text-blue-500 hover:bg-blue-50 opacity-0 group-hover:opacity-100 transition-all"
      >
        <Pencil className="w-3 h-3" />
      </button>
      {row.cogsIsOverride && (
        <button
          type="button"
          onClick={reset}
          disabled={isPending}
          title="Reset to computed value"
          className="p-1 rounded text-zinc-300 hover:text-amber-500 hover:bg-amber-50 opacity-0 group-hover:opacity-100 transition-all disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
    </div>
  )
}

// ── Main table component ────────────────────────────────────────────────────
export function EditableCogsTable({ rows }: { rows: MonthlyFinancialRow[] }) {
  // Recompute totals live from rows (rows update after server revalidation)
  const totRevenue = rows.reduce((s, r) => s + r.revenue, 0)
  const totCogs    = rows.reduce((s, r) => s + r.cogs, 0)
  const totProfit  = totRevenue - totCogs
  const avgMargin  = totRevenue > 0 ? Math.round((totProfit / totRevenue) * 1000) / 10 : 0

  return (
    <div className="overflow-x-auto">
      <table className="phone-cards w-full text-sm min-w-[600px]">
        <thead>
          <tr className="border-b border-zinc-100 bg-zinc-50/80">
            <th className="px-5 py-2.5 text-left text-xs font-medium text-zinc-500">Month</th>
            <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Revenue</th>
            <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">
              Cost of Goods
              <span className="ml-1 text-[10px] text-zinc-400 font-normal normal-case">(click ✎ to edit)</span>
            </th>
            <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Gross Profit</th>
            <th className="px-5 py-2.5 text-right text-xs font-medium text-zinc-500">Margin %</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-50">
          {rows.map((row) => (
            <tr key={row.month} className="hover:bg-zinc-50/40 transition-colors">
              <td className="px-5 py-3 text-sm font-medium text-zinc-800">{row.monthLabel}</td>
              <td className="px-5 py-3 text-right text-sm text-zinc-700 tabular-nums">
                {row.revenue > 0 ? formatCurrency(row.revenue) : <span className="text-zinc-300">—</span>}
              </td>
              <td className="px-5 py-3">
                <CogsCellEditor row={row} />
              </td>
              <td className="px-5 py-3 text-right tabular-nums">
                <span className={`text-sm font-semibold ${row.grossProfit > 0 ? 'text-emerald-600' : row.grossProfit < 0 ? 'text-red-600' : 'text-zinc-300'}`}>
                  {row.revenue > 0 ? formatCurrency(row.grossProfit) : '—'}
                </span>
              </td>
              <td className="px-5 py-3 text-right tabular-nums">
                {row.revenue > 0 ? (
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                    row.marginPct >= 30 ? 'bg-emerald-50 text-emerald-700' :
                    row.marginPct >= 15 ? 'bg-amber-50 text-amber-700' :
                    'bg-red-50 text-red-700'
                  }`}>
                    {row.marginPct}%
                  </span>
                ) : <span className="text-zinc-300 text-sm">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-zinc-200 bg-zinc-50">
            <td className="px-5 py-3 text-xs font-bold text-zinc-600 uppercase tracking-wide">Total</td>
            <td className="px-5 py-3 text-right text-sm font-bold text-zinc-900 tabular-nums">{formatCurrency(totRevenue)}</td>
            <td className="px-5 py-3 text-right text-sm font-bold text-red-600 tabular-nums">{formatCurrency(totCogs)}</td>
            <td className="px-5 py-3 text-right text-sm font-bold text-emerald-700 tabular-nums">{formatCurrency(totProfit)}</td>
            <td className="px-5 py-3 text-right">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                avgMargin >= 30 ? 'bg-emerald-100 text-emerald-800' :
                avgMargin >= 15 ? 'bg-amber-100 text-amber-800' :
                'bg-red-100 text-red-800'
              }`}>
                {avgMargin}%
              </span>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
