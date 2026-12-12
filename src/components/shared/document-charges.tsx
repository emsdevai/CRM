'use client'

// Fields and totals shared by the quotation builder, the quotation edit form and
// the invoice edit form, so all three ask for and show the same things:
// extra charges (with or without GST), the GST type, and the terms.

import { PackagePlus, RotateCcw } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import type { DocumentTotals } from '@/lib/document-totals'
import type { ChargesValue, TaxTypeChoice } from '@/lib/document-charges'

export {
  EMPTY_CHARGES,
  chargesFromRecord,
  chargesToInput,
  resolveTaxChoice,
  termsToInput,
  type BuyerPlace,
  type ChargesValue,
  type TaxTypeChoice,
} from '@/lib/document-charges'

const fieldCls = cn(
  'w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
  'px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400',
  'focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50',
)

const GST_RATES = [5, 12, 18, 28]

// ---------------------------------------------------------------------------
// Extra charges + GST type
// ---------------------------------------------------------------------------
export function DocumentChargesFields({
  value,
  onChange,
  disabled,
  resolved,
  className,
}: {
  value: ChargesValue
  onChange: (next: ChargesValue) => void
  disabled?: boolean
  /** What "Automatic" currently works out to, for the hint under the GST type. */
  resolved: { interState: boolean; assumed: boolean; auto: boolean }
  className?: string
}) {
  const set = (patch: Partial<ChargesValue>) => onChange({ ...value, ...patch })

  return (
    <div className={cn('grid grid-cols-1 sm:grid-cols-2 gap-4', className)}>
      {/* Extra charges */}
      <div>
        <label htmlFor="extra-charges" className="block text-xs font-medium text-zinc-500 mb-1.5">
          <span className="flex items-center gap-1.5">
            <PackagePlus className="w-3.5 h-3.5" />
            Extra Charges (optional)
          </span>
        </label>
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-400 pointer-events-none">₹</span>
          <input
            id="extra-charges"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={value.extraCharges || ''}
            onChange={(e) => set({ extraCharges: Math.max(0, parseFloat(e.target.value) || 0) })}
            placeholder="0"
            disabled={disabled}
            className={cn(fieldCls, 'pl-7')}
          />
        </div>
        <p className="text-xs text-zinc-400 mt-1">Packing, loading, installation and the like. Added before the Subtotal.</p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-2">
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={value.extraGst}
              onChange={(e) => set({ extraGst: e.target.checked })}
              disabled={disabled || value.extraCharges <= 0}
              className="rounded border-zinc-300 text-blue-600 focus:ring-blue-500"
            />
            Charge GST on extra charges
          </label>
          {value.extraGst && value.extraCharges > 0 && (
            <select
              aria-label="GST rate on extra charges"
              value={value.extraGstPct}
              onChange={(e) => set({ extraGstPct: Number(e.target.value) })}
              disabled={disabled}
              className={cn(fieldCls, 'w-24 py-1.5')}
            >
              {(GST_RATES.includes(value.extraGstPct) ? GST_RATES : [...GST_RATES, value.extraGstPct]).map((rate) => (
                <option key={rate} value={rate}>{rate}%</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* GST type */}
      <div>
        <label htmlFor="gst-type" className="block text-xs font-medium text-zinc-500 mb-1.5">GST Type</label>
        <select
          id="gst-type"
          value={value.taxType}
          onChange={(e) => set({ taxType: e.target.value as TaxTypeChoice })}
          disabled={disabled}
          className={fieldCls}
        >
          <option value="auto">Automatic — from the customer&apos;s state</option>
          <option value="intra">CGST + SGST (within Rajasthan)</option>
          <option value="inter">IGST (customer in another state)</option>
        </select>
        <p className="text-xs text-zinc-400 mt-1">
          {resolved.auto
            ? resolved.assumed
              ? 'Customer’s state is not on record, so CGST + SGST is used. Choose IGST here if they are outside Rajasthan.'
              : resolved.interState
                ? 'This customer is in another state: IGST will be charged.'
                : 'This customer is in Rajasthan: CGST + SGST will be charged.'
            : resolved.interState
              ? 'IGST at the full GST rate of each item.'
              : 'Half the GST rate of each item as CGST and half as SGST.'}
        </p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------
function Row({ label, value, tone }: { label: React.ReactNode; value: React.ReactNode; tone?: 'muted' | 'negative' | 'strong' }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5">
      <span className={cn(tone === 'strong' ? 'font-medium text-zinc-800 dark:text-zinc-200' : 'text-zinc-500')}>{label}</span>
      <span
        className={cn(
          'font-medium tabular-nums',
          tone === 'negative' ? 'text-red-600' : 'text-zinc-900 dark:text-zinc-100',
        )}
      >
        {value}
      </span>
    </div>
  )
}

const half = (rate: number) => String(Math.round(rate * 50) / 100)

export function DocumentTotalsBox({
  totals,
  interState,
  children,
  grandTotal,
  className,
}: {
  totals: DocumentTotals
  interState: boolean
  /** Extra rows shown just above the Grand Total (card surcharge on invoices). */
  children?: React.ReactNode
  /** Overrides totals.grandTotal when the caller adds something on top of it. */
  grandTotal?: number
  className?: string
}) {
  const rate = totals.uniformGstPct
  return (
    <div
      className={cn(
        'w-full max-w-xs rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
        'divide-y divide-zinc-100 dark:divide-zinc-800 text-sm overflow-hidden',
        className,
      )}
    >
      <Row label="Amount" value={formatCurrency(totals.gross)} />
      {totals.discount > 0 && <Row label="Discount" value={`−${formatCurrency(totals.discount)}`} tone="negative" />}
      {totals.extraCharges > 0 && (
        <Row
          label={totals.extraChargesGstPct > 0 ? 'Extra Charges' : 'Extra Charges (no GST)'}
          value={`+${formatCurrency(totals.extraCharges)}`}
        />
      )}
      <Row label="Subtotal" value={formatCurrency(totals.subTotal)} tone="strong" />
      {interState ? (
        <Row label={`IGST${rate !== null ? ` ${rate}%` : ''}`} value={formatCurrency(totals.gst)} />
      ) : (
        <>
          <Row label={`CGST${rate !== null ? ` ${half(rate)}%` : ''}`} value={formatCurrency(totals.gst / 2)} />
          <Row label={`SGST${rate !== null ? ` ${half(rate)}%` : ''}`} value={formatCurrency(totals.gst / 2)} />
        </>
      )}
      {totals.freight > 0 && <Row label="Freight" value={`+${formatCurrency(totals.freight)}`} />}
      {children}
      <div className="flex justify-between gap-4 px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">Grand Total</span>
        <span className="font-bold text-lg text-zinc-900 dark:text-zinc-100 tabular-nums">
          {formatCurrency(grandTotal ?? totals.grandTotal)}
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Terms and conditions
// ---------------------------------------------------------------------------
export function TermsField({
  value,
  onChange,
  standardTerms,
  disabled,
  hint,
}: {
  value: string
  onChange: (next: string) => void
  /** The company's standard terms, one per line. */
  standardTerms: string
  disabled?: boolean
  hint?: string
}) {
  const isStandard = value.trim() === standardTerms.trim()
  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <label htmlFor="document-terms" className="block text-xs font-medium text-zinc-500">
          Terms and Conditions
        </label>
        {!isStandard && standardTerms.trim() && (
          <button
            type="button"
            onClick={() => onChange(standardTerms)}
            disabled={disabled}
            className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50"
          >
            <RotateCcw className="w-3 h-3" />
            Use standard terms
          </button>
        )}
      </div>
      <textarea
        id="document-terms"
        rows={Math.min(10, Math.max(4, value.split('\n').length + 1))}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={4000}
        placeholder="One term per line"
        disabled={disabled}
        className={cn(fieldCls, 'resize-y leading-relaxed')}
      />
      <p className="text-xs text-zinc-400 mt-1">
        {hint ?? 'One term per line; they are numbered on the document. Change them for this document only (government tender, retailer, manufacturer…).'}
      </p>
    </div>
  )
}
