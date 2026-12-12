'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DELIVERY_STATUSES, type DeliveryStatus } from '@/lib/delivery'
import { updateDelivery } from '@/lib/actions/deliveries'

interface DeliveryEditorProps {
  invoiceId: string
  status: string
  expectedDate: string | null
  notes?: string | null
  /** compact = one inline row (lists); full = stacked with a notes field (invoice page) */
  variant?: 'compact' | 'full'
}

const fieldCls = cn(
  'text-sm px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-800',
  'focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600',
  'disabled:opacity-60',
)

export function DeliveryEditor({
  invoiceId,
  status,
  expectedDate,
  notes,
  variant = 'compact',
}: DeliveryEditorProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [noteDraft, setNoteDraft] = useState(notes ?? '')
  const dateTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (dateTimer.current) clearTimeout(dateTimer.current)
    }
  }, [])

  function save(input: Parameters<typeof updateDelivery>[1], successMessage: string) {
    startTransition(async () => {
      const { error } = await updateDelivery(invoiceId, input)
      if (error) {
        toast.error(error)
        return
      }
      toast.success(successMessage)
      router.refresh()
    })
  }

  /**
   * A date typed on the keyboard passes through values like 0002-12-15 on the way to
   * 2026-12-15, so wait for a pause and ignore anything outside a sensible range.
   * Leaving the field saves at once.
   */
  function queueDateSave(value: string, delayMs: number) {
    if (dateTimer.current) clearTimeout(dateTimer.current)
    if (value === (expectedDate ?? '')) return
    if (value !== '' && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '2020-01-01' && value <= '2100-12-31')) return
    const commit = () => save({ expected_delivery_date: value || null }, value ? 'Delivery date updated' : 'Delivery date cleared')
    if (delayMs === 0) commit()
    else dateTimer.current = setTimeout(commit, delayMs)
  }

  const isDelivered = status === 'Delivered'
  const noteChanged = noteDraft.trim() !== (notes ?? '').trim()

  const controls = (
    <>
      <label className="sr-only" htmlFor={`delivery-status-${invoiceId}`}>
        Delivery status
      </label>
      <select
        id={`delivery-status-${invoiceId}`}
        value={status}
        disabled={pending}
        onChange={(e) =>
          save(
            { delivery_status: e.target.value as DeliveryStatus },
            `Marked as ${e.target.value}`,
          )
        }
        className={fieldCls}
      >
        {DELIVERY_STATUSES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor={`delivery-date-${invoiceId}`}>
        Expected delivery date
      </label>
      <input
        id={`delivery-date-${invoiceId}`}
        type="date"
        // key resets the field when the server value changes after a refresh
        key={expectedDate ?? 'none'}
        defaultValue={expectedDate ?? ''}
        disabled={pending}
        min="2020-01-01"
        max="2100-12-31"
        onChange={(e) => queueDateSave(e.target.value, 900)}
        onBlur={(e) => queueDateSave(e.target.value, 0)}
        className={cn(fieldCls, 'tabular-nums')}
      />

      {!isDelivered && (
        <button
          type="button"
          disabled={pending}
          onClick={() => save({ delivery_status: 'Delivered' }, 'Marked as Delivered')}
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-medium rounded-lg whitespace-nowrap',
            'text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100',
            'transition-colors disabled:opacity-60',
          )}
        >
          {pending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5" />
          )}
          Mark delivered
        </button>
      )}
    </>
  )

  if (variant === 'compact') {
    return <div className="flex flex-wrap items-center gap-2">{controls}</div>
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">{controls}</div>
      <div className="flex items-start gap-2">
        <label className="sr-only" htmlFor={`delivery-notes-${invoiceId}`}>
          Delivery notes
        </label>
        <textarea
          id={`delivery-notes-${invoiceId}`}
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          rows={2}
          maxLength={500}
          disabled={pending}
          placeholder="Delivery notes — address landmark, preferred time, reason for delay…"
          className={cn(fieldCls, 'flex-1 resize-none')}
        />
        <button
          type="button"
          disabled={pending || !noteChanged}
          onClick={() => save({ delivery_notes: noteDraft.trim() || null }, 'Delivery note saved')}
          className={cn(
            'px-3 py-1.5 text-sm font-medium rounded-lg transition-colors',
            noteChanged
              ? 'bg-blue-600 hover:bg-blue-700 text-white'
              : 'bg-zinc-100 text-zinc-400 cursor-not-allowed',
            'disabled:opacity-60',
          )}
        >
          Save note
        </button>
      </div>
    </div>
  )
}
