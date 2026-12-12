'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ChevronDown, Loader2, Save } from 'lucide-react'
import { cn } from '@/lib/utils'
import { updateInvoiceFull } from '@/lib/actions/invoices'

const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'] as const
const CARD_TYPES      = ['Debit Card', 'Credit Card'] as const

interface Props {
  invoiceId: string
  invoiceItems: Array<{
    product_id?: string | null
    custom_description?: string | null
    name: string
    sku?: string | null
    image_url?: string | null
    qty: number
    unit_price: number
    discount_pct: number
    gst_pct: number
  }>
  initialMethod: string
  initialCardType: string
  initialSurchargePct: number
  initialReference: string
  initialMeta: Record<string, string>
}

export function PaymentMethodUpdater({
  invoiceId,
  invoiceItems,
  initialMethod,
  initialCardType,
  initialSurchargePct,
  initialReference,
  initialMeta,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  const [method,      setMethod]      = useState(initialMethod)
  const [cardType,    setCardType]    = useState(initialCardType)
  const [surcharge,   setSurcharge]   = useState(initialSurchargePct)
  const [reference,   setReference]   = useState(initialReference)
  const [meta,        setMeta]        = useState(initialMeta)
  const [expanded,    setExpanded]    = useState(false)

  const isDirty =
    method      !== initialMethod      ||
    cardType    !== initialCardType    ||
    surcharge   !== initialSurchargePct ||
    reference   !== initialReference   ||
    JSON.stringify(meta) !== JSON.stringify(initialMeta)

  function patchMeta(patch: Record<string, string>) {
    setMeta((prev) => ({ ...prev, ...patch }))
  }

  async function handleSave() {
    startTransition(async () => {
      const { error } = await updateInvoiceFull(invoiceId, {
        payment_method:      method    || null,
        payment_card_type:   cardType  || null,
        card_surcharge_pct:  surcharge,
        payment_reference:   reference || null,
        payment_meta:        meta,
        items: invoiceItems,
      })
      if (error) {
        toast.error(error)
      } else {
        toast.success('Payment details updated')
        router.refresh()
        setExpanded(false)
      }
    })
  }

  const inputCls = cn(
    'w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900',
    'placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600',
  )

  return (
    <div className="rounded-xl border border-zinc-200 overflow-hidden">
      {/* Header toggle */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 bg-zinc-50 hover:bg-zinc-100 transition-colors text-left"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-zinc-700">Payment Method</span>
          {method && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">
              {method}{cardType ? ` · ${cardType}` : ''}
            </span>
          )}
        </div>
        <ChevronDown className={cn('w-4 h-4 text-zinc-400 transition-transform', expanded && 'rotate-180')} />
      </button>

      {/* Editable fields */}
      {expanded && (
        <div className="px-4 py-4 space-y-4 border-t border-zinc-100">
          {/* Method */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Method</label>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMethod(m); setCardType(''); setSurcharge(0); setReference(''); setMeta({}) }}
                  className={cn(
                    'px-3 py-1.5 rounded-full text-sm font-medium border transition-colors',
                    method === m
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-zinc-600 border-zinc-300 hover:border-blue-500 hover:text-blue-700',
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Card-specific fields */}
          {method === 'Card' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Card Type</label>
                  <select value={cardType} onChange={(e) => setCardType(e.target.value)} className={inputCls}>
                    <option value="">— Select —</option>
                    {CARD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Last 4 Digits</label>
                  <input
                    type="text" maxLength={4} value={meta.card_last4 ?? ''}
                    onChange={(e) => patchMeta({ card_last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                    placeholder="4321" className={inputCls}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Surcharge %</label>
                <div className="relative">
                  <input
                    type="number" min="0" max="10" step="0.5" value={surcharge}
                    onChange={(e) => setSurcharge(Math.max(0, Math.min(10, Number(e.target.value))))}
                    className={inputCls}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-zinc-400 pointer-events-none">%</span>
                </div>
              </div>
            </>
          )}

          {/* UPI */}
          {method === 'UPI' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">UPI Transaction ID / UTR</label>
              <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="407123456789" className={inputCls} />
            </div>
          )}

          {/* Bank Transfer */}
          {method === 'Bank Transfer' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Bank Name</label>
                <input type="text" value={meta.bank_name ?? ''} onChange={(e) => patchMeta({ bank_name: e.target.value })} placeholder="e.g. HDFC Bank" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Transaction Ref / UTR</label>
                <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="HDFCR2024..." className={inputCls} />
              </div>
            </div>
          )}

          {/* Cheque */}
          {method === 'Cheque' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Cheque Number</label>
                <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="012345" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Bank Name</label>
                <input type="text" value={meta.bank_name ?? ''} onChange={(e) => patchMeta({ bank_name: e.target.value })} placeholder="State Bank of India" className={inputCls} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 uppercase tracking-wide">Cheque Date</label>
                <input type="date" value={meta.cheque_date ?? ''} onChange={(e) => patchMeta({ cheque_date: e.target.value })} className={inputCls} />
              </div>
            </div>
          )}

          {/* Save button */}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleSave}
              disabled={!isDirty || isPending}
              className={cn(
                'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors',
                isDirty && !isPending
                  ? 'bg-blue-700 hover:bg-blue-800 text-white'
                  : 'bg-zinc-100 text-zinc-400 cursor-not-allowed',
              )}
            >
              {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Payment Details
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
