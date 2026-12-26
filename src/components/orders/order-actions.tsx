'use client'

// What can be done on an order's page: move the stage, write a note, give it to
// someone, delete it, and (admins) payments.

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Check, Loader2, Plus, Send, Trash2 } from 'lucide-react'
import { addOrderNote, addOrderPayment, assignOrder, deleteOrder, removeOrderPayment, setOrderStage, type OrderDetail } from '@/lib/actions/orders'
import type { OrderPerson } from '@/lib/server/order-staff'
import { CANCELLED_STAGE, DONE_STAGE } from '@/lib/orders'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { DateInput } from '@/components/orders/date-input'
import { PAYMENT_METHODS, PersonSelect } from '@/components/orders/order-form'
import { inputCls, labelCls, PaymentBadge, primaryBtn, quietBtn } from '@/components/orders/order-bits'
import { cn, formatCurrency } from '@/lib/utils'
import { formatDaySlash, todayIST } from '@/lib/utils/dates'

function useSave() {
  const router = useRouter()
  const [busy, start] = useTransition()
  const running = useRef(false) // stops a fast second press
  const run = (work: () => Promise<{ error: string | null }>, done: string, after?: () => void) => {
    if (running.current) return
    running.current = true
    start(async () => {
      const { error } = await work()
        .catch(() => ({ error: 'No answer from the server. Refresh the page and check.' }))
        .finally(() => { running.current = false })
      if (error) { toast.error(error); return }
      toast.success(done)
      after?.()
      router.refresh()
    })
  }
  return { busy, run }
}

export function OrderStageStepper({ orderId, stage, stages, canCancel }: { orderId: string; stage: string; stages: string[]; canCancel: boolean }) {
  const { busy, run } = useSave()
  const current = stages.indexOf(stage)
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-900">Order stage</h2>
        {busy && <Loader2 className="h-4 w-4 animate-spin text-blue-700" />}
      </div>
      <div className="space-y-1.5">
        {stages.map((name, index) => {
          const isCurrent = name === stage
          const isPast = stage !== CANCELLED_STAGE && index < current
          const locked = !canCancel && (name === CANCELLED_STAGE || stage === CANCELLED_STAGE)
          return (
            <button
              key={name}
              type="button"
              disabled={busy || isCurrent || locked}
              aria-current={isCurrent ? 'step' : undefined}
              onClick={() => run(() => setOrderStage(orderId, name), `Order is now: ${name}`)}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                isCurrent && name === DONE_STAGE && 'border-emerald-400 bg-emerald-50 font-semibold text-emerald-700',
                isCurrent && name === CANCELLED_STAGE && 'border-red-400 bg-red-50 font-semibold text-red-700',
                isCurrent && name !== DONE_STAGE && name !== CANCELLED_STAGE && 'border-blue-400 bg-blue-50 font-semibold text-blue-700',
                !isCurrent && isPast && 'border-zinc-200 bg-zinc-50 text-zinc-500',
                !isCurrent && !isPast && 'border-zinc-200 text-zinc-600 hover:bg-zinc-50',
                locked && 'opacity-50',
              )}
            >
              <span className={cn('flex h-5 w-5 flex-none items-center justify-center rounded-full border text-[10px]', isPast ? 'border-zinc-300 bg-zinc-200' : 'border-current')}>
                {isPast ? <Check className="h-3 w-3" /> : index + 1}
              </span>
              {name}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function OrderAssign({ orderId, assignedTo, people }: { orderId: string; assignedTo: string | null; people: OrderPerson[] }) {
  const { busy, run } = useSave()
  const [value, setValue] = useState(assignedTo ?? '')
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <label htmlFor="reassign" className="mb-2 block text-sm font-semibold text-zinc-900">Reassign order</label>
      <div className="flex gap-2">
        <PersonSelect id="reassign" value={value} people={people} empty="Nobody" onChange={setValue} disabled={busy} />
        <button type="button" className={primaryBtn} disabled={busy || value === (assignedTo ?? '')} onClick={() => run(() => assignOrder(orderId, value || null), 'Order reassigned')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
        </button>
      </div>
    </div>
  )
}

export function OrderNoteBox({ orderId }: { orderId: string }) {
  const { busy, run } = useSave()
  const [note, setNote] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (note.trim()) run(() => addOrderNote(orderId, note), 'Note sent', () => setNote(''))
      }}
      className="flex items-end gap-2"
    >
      <textarea rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Write a note. Everyone on this order can read it and reply." aria-label="Note" className={cn(inputCls, 'resize-y')} />
      <button type="submit" disabled={busy || !note.trim()} className={primaryBtn} aria-label="Send note">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        Send
      </button>
    </form>
  )
}

export function OrderDelete({ orderId, orderNo }: { orderId: string; orderNo: number }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(quietBtn, 'text-red-600')}><Trash2 className="h-4 w-4" /> Delete</button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete order ${orderNo}?`}
        description="The order, its notes, photos and payments are deleted for good. To keep a record, move it to Cancelled instead."
        confirmLabel="Delete"
        variant="destructive"
        loading={busy}
        onConfirm={async () => {
          setBusy(true)
          const { error } = await deleteOrder(orderId)
          setBusy(false)
          if (error) { toast.error(error); return }
          toast.success(`Order ${orderNo} deleted`)
          router.push('/orders')
          router.refresh()
        }}
      />
    </>
  )
}

export function OrderMoney({ orderId, money }: { orderId: string; money: NonNullable<OrderDetail['money']> }) {
  const { busy, run } = useSave()
  const [adding, setAdding] = useState(false)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('Cash')
  const [paidOn, setPaidOn] = useState(todayIST())
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-900">Payment <span className="font-normal text-zinc-500">(only admins see this)</span></h2>
        <PaymentBadge status={money.status} />
      </div>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        {([['Total', money.total], ['Received', money.paid], ['Balance due', money.due]] as const).map(([label, value]) => (
          <div key={label} className="rounded-lg bg-zinc-50 p-2.5">
            <dt className="text-xs text-zinc-500">{label}</dt>
            <dd className="font-semibold tabular-nums text-zinc-900">{formatCurrency(value)}</dd>
          </div>
        ))}
      </dl>
      {money.payments.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-100">
          {money.payments.map((payment) => (
            <li key={payment.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium tabular-nums text-zinc-900">{formatCurrency(payment.amount)}</span>
                <span className="ml-2 text-zinc-500">{[payment.method, formatDaySlash(payment.paid_on), payment.note].filter(Boolean).join(' · ')}</span>
              </span>
              <button type="button" disabled={busy} onClick={() => { if (window.confirm('Remove this payment?')) run(() => removeOrderPayment(orderId, payment.id), 'Payment removed') }} className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove payment of ${formatCurrency(payment.amount)}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {money.status === 'No price yet' ? (
        <p className="mt-3 text-sm text-zinc-500">Edit the order and enter the rate of each item to see the total and add payments.</p>
      ) : money.due > 0 && !adding ? (
        <button type="button" onClick={() => { setAmount(String(money.due)); setAdding(true) }} className={cn(quietBtn, 'mt-3')}><Plus className="h-4 w-4" /> Add payment</button>
      ) : adding && (
        <form
          className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-zinc-200 p-3"
          onSubmit={(event) => {
            event.preventDefault()
            run(() => addOrderPayment(orderId, { amount: Number(amount), method, paid_on: paidOn }), 'Payment added', () => setAdding(false))
          }}
        >
          <div><label htmlFor="pay-amount" className={labelCls}>Amount (₹)</label><input id="pay-amount" type="number" min="0.01" step="0.01" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} /></div>
          <div><label htmlFor="pay-method" className={labelCls}>Paid by</label><select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
          <div className="col-span-2"><label htmlFor="pay-date" className={labelCls}>Date</label><DateInput id="pay-date" required value={paidOn} onChange={setPaidOn} /></div>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setAdding(false)} className={quietBtn}>Cancel</button>
            <button type="submit" disabled={busy} className={primaryBtn}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save payment</button>
          </div>
        </form>
      )}
    </section>
  )
}
