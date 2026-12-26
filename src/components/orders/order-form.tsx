'use client'

// New order and edit order: the paper order form, on screen.

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Camera, ImagePlus, Loader2, Plus, Search, Trash2, UserCheck, X } from 'lucide-react'
import { createOrder, searchOrderCustomers, updateOrder, uploadOrderPhoto, type OrderCustomer, type OrderDetail, type OrderOptions } from '@/lib/actions/orders'
import { itemsTotal, orderProblem, type OrderInput } from '@/lib/orders'
import { INDIAN_STATES } from '@/lib/constants'
import { cn, formatCurrency } from '@/lib/utils'
import { compressImage } from '@/lib/utils/compress-image'
import { todayIST } from '@/lib/utils/dates'
import { useAccess } from '@/components/providers/app-settings'
import { inputCls, labelCls, primaryBtn, quietBtn } from '@/components/orders/order-bits'

export const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque']

interface ItemDraft {
  key: string
  id: string | null
  name: string
  size: string
  description: string
  qty: string
  rate: string
}

interface FormState {
  orderNo: string
  orderDate: string
  customerDate: string
  factoryDate: string
  customer: { id: string; name: string } | null
  name: string
  phone: string
  address: string
  city: string
  state: string
  departmentId: string
  takenBy: string
  assignedTo: string
  instructions: string
  photos: { path: string; url: string }[]
  items: ItemDraft[]
  advance: string
  advanceMethod: string
}

const newItem = (): ItemDraft => ({ key: Math.random().toString(36).slice(2), id: null, name: '', size: '', description: '', qty: '1', rate: '' })

function startState(order: OrderDetail | undefined, userId: string): FormState {
  if (!order) {
    return {
      orderNo: '', orderDate: todayIST(), customerDate: '', factoryDate: '', customer: null, name: '', phone: '', address: '', city: '', state: '',
      departmentId: '', takenBy: userId, assignedTo: '', instructions: '', photos: [], items: [newItem()], advance: '', advanceMethod: 'Cash',
    }
  }
  return {
    orderNo: String(order.order_no),
    orderDate: order.order_date,
    customerDate: order.customer_delivery_date ?? '',
    factoryDate: order.factory_delivery_date ?? '',
    customer: order.customer ? { id: order.customer.id, name: order.customer_name } : null,
    name: order.customer_name,
    phone: order.customer?.phone ?? '',
    address: order.customer?.address ?? '',
    city: order.customer?.city ?? '',
    state: order.customer?.state ?? '',
    departmentId: order.department_id ?? '',
    takenBy: order.taken_by ?? '',
    assignedTo: order.assigned_to ?? '',
    instructions: order.instructions ?? '',
    photos: order.photos,
    items: order.items.map((item) => ({
      key: item.id, id: item.id, name: item.name, size: item.size ?? '', description: item.description ?? '', qty: String(item.qty), rate: item.rate === null ? '' : String(item.rate),
    })),
    advance: '',
    advanceMethod: 'Cash',
  }
}

const NO_CONNECTION = 'No answer from the server. Check Orders before you try again.'

export function OrderForm({ options, order, userId }: { options: OrderOptions; order?: OrderDetail; userId: string }) {
  const router = useRouter()
  const access = useAccess()
  const isAdmin = access.role === 'admin'
  const isEdit = order !== undefined
  // The customer's details are only editable by someone who can see them.
  const showCustomer = !isEdit || order.customer !== null

  const [form, setForm] = useState<FormState>(() => startState(order, userId))
  const [saving, setSaving] = useState(false)
  // Set at once, unlike state, so a fast second press cannot place the order twice.
  const sending = useRef(false)
  const [uploading, setUploading] = useState(0)
  const set = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }))
  const setItem = (key: string, patch: Partial<ItemDraft>) =>
    setForm((current) => ({ ...current, items: current.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) }))

  // ── A new order is kept in this browser until it is saved ─────────────────
  const draftKey = `jb:new-order-draft:v1:${userId}`
  const [draftReady, setDraftReady] = useState(isEdit)
  useEffect(() => {
    if (isEdit) return
    try {
      const saved = JSON.parse(window.localStorage.getItem(draftKey) ?? 'null') as { at: number; form: FormState } | null
      if (saved && Date.now() - saved.at < 7 * 86_400_000 && Array.isArray(saved.form?.items)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's storage can only be read after the first render
        setForm({ ...startState(undefined, userId), ...saved.form })
        toast.info('Your unfinished order is back')
      }
    } catch {
      // unreadable: start with an empty form
    }
    setDraftReady(true)
  }, [draftKey, isEdit, userId])

  const saved = useRef(false)
  useEffect(() => {
    if (isEdit || !draftReady) return
    const typed = form.name || form.phone || form.instructions || form.photos.length > 0 || form.items.some((item) => item.name)
    try {
      if (typed && !saved.current) window.localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), form }))
      else window.localStorage.removeItem(draftKey)
    } catch {
      // storage blocked: the form still works
    }
  }, [draftKey, draftReady, form, isEdit])

  // ── Photos ────────────────────────────────────────────────────────────────
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  async function addPhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).filter((file) => file.type.startsWith('image/'))
    event.target.value = ''
    if (form.photos.length + files.length > 10) { toast.error('An order can have 10 photos at most'); return }
    setUploading((n) => n + files.length)
    for (const file of files) {
      let ready = file
      try {
        ready = await compressImage(file, { maxSizeMB: 0.5, maxWidthOrHeight: 1800 })
      } catch {
        // some phone formats cannot be shrunk in the browser; send it as it is
      }
      const data = new FormData()
      data.append('file', ready)
      const { photo, error } = await uploadOrderPhoto(data)
      if (photo) setForm((current) => ({ ...current, photos: [...current.photos, photo] }))
      else toast.error(error ?? 'Photo upload failed')
      setUploading((n) => n - 1)
    }
  }

  // ── Save ──────────────────────────────────────────────────────────────────
  const numeric = form.items.map((item) => ({ qty: Number(item.qty) || 0, rate: Number(item.rate) || 0 }))
  const total = itemsTotal(numeric)
  const advance = Number(form.advance) || 0

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (uploading > 0) { toast.error('Wait until the photos are uploaded'); return }
    const input: OrderInput = {
      order_no: form.orderNo.trim() ? Number(form.orderNo) : null,
      order_date: form.orderDate,
      customer_delivery_date: form.customerDate || null,
      factory_delivery_date: form.factoryDate || null,
      customer_id: form.customer?.id ?? null,
      customer_name: form.name,
      customer_phone: form.phone,
      address: form.address,
      city: form.city,
      state: form.state,
      department_id: form.departmentId || null,
      taken_by: form.takenBy || null,
      assigned_to: form.assignedTo || null,
      instructions: form.instructions,
      photos: form.photos.map((photo) => photo.path),
      items: form.items.map((item) => ({
        id: item.id, name: item.name, size: item.size, description: item.description, qty: Number(item.qty),
        rate: isAdmin && item.rate.trim() !== '' ? Number(item.rate) : null,
      })),
    }
    const problem = orderProblem(input, { needsPhone: showCustomer })
    if (problem) { toast.error(problem); return }
    if (!isEdit && isAdmin && advance > total) { toast.error('The advance is more than the order total'); return }

    if (sending.current) return
    sending.current = true
    setSaving(true)
    if (isEdit) {
      const { error } = await updateOrder(order.id, input).catch(() => ({ error: NO_CONNECTION }))
      setSaving(false)
      if (error) { sending.current = false; toast.error(error); return }
      toast.success('Order updated')
      router.push(`/orders/${order.id}`)
      router.refresh()
      return
    }
    const { data, error } = await createOrder({ ...input, advance: isAdmin && advance > 0 ? { amount: advance, method: form.advanceMethod } : null })
      .catch(() => ({ data: null, error: NO_CONNECTION }))
    setSaving(false)
    if (!data) { sending.current = false; toast.error(error ?? 'The order was not saved'); return }
    saved.current = true
    try { window.localStorage.removeItem(draftKey) } catch { /* nothing to remove */ }
    if (error) toast.error(error)
    else toast.success(`Order ${data.order_no} is placed`)
    router.push(`/orders/${data.id}`)
  }

  const card = 'rounded-xl border border-zinc-200 bg-white p-4 sm:p-5'
  const heading = 'mb-4 text-sm font-semibold text-zinc-900'

  return (
    <form onSubmit={save} className="space-y-5">
      {/* ── Number and dates ──────────────────────────────────────────── */}
      <section className={card}>
        <h2 className={heading}>Order</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="order-no" className={labelCls}>Order number</label>
            <input id="order-no" type="number" min="1" step="1" inputMode="numeric" value={form.orderNo} onChange={(e) => set({ orderNo: e.target.value })} placeholder={`Next: ${options.nextNumber}`} className={inputCls} />
            {!isEdit && <p className="mt-1 text-xs text-zinc-500">Leave empty for the next number</p>}
          </div>
          <div>
            <label htmlFor="order-date" className={labelCls}>Order date *</label>
            <input id="order-date" type="date" required value={form.orderDate} onChange={(e) => set({ orderDate: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="factory-date" className={labelCls}>Factory delivery date</label>
            <input id="factory-date" type="date" value={form.factoryDate} onChange={(e) => set({ factoryDate: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="customer-date" className={labelCls}>Customer delivery date</label>
            <input id="customer-date" type="date" value={form.customerDate} onChange={(e) => set({ customerDate: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="taken-by" className={labelCls}>Order taken by</label>
            <PersonSelect id="taken-by" value={form.takenBy} people={options.people} empty="Choose a person" onChange={(takenBy) => set({ takenBy })} />
          </div>
          <div>
            <label htmlFor="department" className={labelCls}>Department</label>
            <select id="department" value={form.departmentId} onChange={(e) => set({ departmentId: e.target.value })} className={inputCls}>
              <option value="">Choose a department</option>
              {options.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              {/* a department the admin has removed since */}
              {order?.department_id && !options.departments.some((d) => d.id === order.department_id) && (
                <option value={order.department_id}>{order.department}</option>
              )}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="assigned-to" className={labelCls}>Give the order to</label>
            <PersonSelect id="assigned-to" value={form.assignedTo} people={options.people} empty="Nobody yet" onChange={(assignedTo) => set({ assignedTo })} />
          </div>
        </div>
      </section>

      {/* ── Customer ──────────────────────────────────────────────────── */}
      {showCustomer && (
        <section className={card}>
          <h2 className={heading}>Customer</h2>
          {form.customer ? (
            <div className="mb-4 flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5">
              <UserCheck className="h-4 w-4 flex-none text-blue-700" />
              <p className="min-w-0 flex-1 truncate text-sm font-medium text-blue-900">{form.customer.name}</p>
              <button type="button" onClick={() => set({ customer: null })} className="text-xs font-medium text-blue-700 hover:underline">Change</button>
            </div>
          ) : (
            <CustomerSearch
              onPick={(c) => set({
                customer: { id: c.id, name: c.name }, name: c.name, phone: c.phone ?? '', address: c.address ?? '', city: c.city ?? '', state: c.state ?? '',
              })}
            />
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="customer-name" className={labelCls}>Name *</label>
              <input id="customer-name" value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} autoComplete="off" />
            </div>
            <div>
              <label htmlFor="customer-phone" className={labelCls}>Mobile number *</label>
              <input id="customer-phone" type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} className={inputCls} autoComplete="off" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="customer-address" className={labelCls}>Address</label>
              <input id="customer-address" value={form.address} onChange={(e) => set({ address: e.target.value })} className={inputCls} autoComplete="off" />
            </div>
            <div>
              <label htmlFor="customer-city" className={labelCls}>City</label>
              <input id="customer-city" value={form.city} onChange={(e) => set({ city: e.target.value })} className={inputCls} autoComplete="off" />
            </div>
            <div>
              <label htmlFor="customer-state" className={labelCls}>State</label>
              <select id="customer-state" value={form.state} onChange={(e) => set({ state: e.target.value })} className={inputCls}>
                <option value="">Choose a state</option>
                {[...new Set([...INDIAN_STATES, ...(form.state ? [form.state] : [])])].map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
            </div>
          </div>
          {!form.customer && <p className="mt-3 text-xs text-zinc-500">A new customer is added to Customers when you save.</p>}
        </section>
      )}

      {/* ── Items ─────────────────────────────────────────────────────── */}
      <section className={card}>
        <h2 className={heading}>What to make</h2>
        <div className="space-y-4">
          {form.items.map((item, index) => (
            <div key={item.key} className="rounded-lg border border-zinc-200 bg-zinc-50/60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-500">Item {index + 1}</span>
                {form.items.length > 1 && (
                  <button type="button" onClick={() => set({ items: form.items.filter((other) => other.key !== item.key) })} className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove item ${index + 1}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-6 gap-3">
                <div className="col-span-6 sm:col-span-3">
                  <label htmlFor={`name-${item.key}`} className={labelCls}>Item *</label>
                  <input id={`name-${item.key}`} value={item.name} onChange={(e) => setItem(item.key, { name: e.target.value })} placeholder="e.g. Bed, ply 19 mm" className={inputCls} />
                </div>
                <div className={cn('col-span-4', isAdmin ? 'sm:col-span-1' : 'sm:col-span-2')}>
                  <label htmlFor={`size-${item.key}`} className={labelCls}>Size</label>
                  <input id={`size-${item.key}`} value={item.size} onChange={(e) => setItem(item.key, { size: e.target.value })} placeholder='78" × 60"' className={inputCls} />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor={`qty-${item.key}`} className={labelCls}>Qty *</label>
                  <input id={`qty-${item.key}`} type="number" min="1" step="1" inputMode="numeric" value={item.qty} onChange={(e) => setItem(item.key, { qty: e.target.value })} className={inputCls} />
                </div>
                {isAdmin && (
                  <div className="col-span-6 sm:col-span-1">
                    <label htmlFor={`rate-${item.key}`} className={labelCls}>Rate (₹)</label>
                    <input id={`rate-${item.key}`} type="number" min="0" step="0.01" inputMode="decimal" value={item.rate} onChange={(e) => setItem(item.key, { rate: e.target.value })} className={inputCls} />
                  </div>
                )}
                <div className="col-span-6">
                  <label htmlFor={`text-${item.key}`} className={labelCls}>Details</label>
                  <textarea id={`text-${item.key}`} rows={2} value={item.description} onChange={(e) => setItem(item.key, { description: e.target.value })} placeholder="Height, material, cloth, colour, finish…" className={cn(inputCls, 'resize-y')} />
                </div>
              </div>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => set({ items: [...form.items, newItem()] })} className={cn(quietBtn, 'mt-3')}>
          <Plus className="h-4 w-4" /> Add another item
        </button>
      </section>

      {/* ── Photos and instructions ───────────────────────────────────── */}
      <section className={card}>
        <h2 className={heading}>Sketch or photos</h2>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={addPhotos} aria-label="Take a photo" />
        <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" onChange={addPhotos} aria-label="Choose photos" />
        <div className="flex flex-wrap items-center gap-3">
          {form.photos.map((photo) => (
            <div key={photo.path} className="relative h-24 w-24">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private photo behind a link that expires */}
              <img src={photo.url} alt="Order photo" className="h-24 w-24 rounded-lg border border-zinc-200 object-cover" />
              <button type="button" onClick={() => set({ photos: form.photos.filter((other) => other.path !== photo.path) })} className="absolute -right-2 -top-2 rounded-full bg-red-600 p-1 text-white" aria-label="Remove photo">
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {uploading > 0 && <span className="inline-flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Uploading…</span>}
          <button type="button" className={quietBtn} onClick={() => cameraRef.current?.click()}><Camera className="h-4 w-4" /> Take photo</button>
          <button type="button" className={quietBtn} onClick={() => galleryRef.current?.click()}><ImagePlus className="h-4 w-4" /> From gallery</button>
        </div>
        <div className="mt-4">
          <label htmlFor="instructions" className={labelCls}>Instructions for the factory</label>
          <textarea id="instructions" rows={3} value={form.instructions} onChange={(e) => set({ instructions: e.target.value })} className={cn(inputCls, 'resize-y')} />
        </div>
      </section>

      {/* ── Money: admins only ────────────────────────────────────────── */}
      {isAdmin && (
        <section className={card}>
          <h2 className={heading}>Payment <span className="font-normal text-zinc-500">(only admins see this)</span></h2>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <dt className={labelCls}>Total</dt>
              <dd className="py-2 text-lg font-semibold tabular-nums text-zinc-900">{formatCurrency(total)}</dd>
            </div>
            {!isEdit && (
              <>
                <div>
                  <dt><label htmlFor="advance" className={labelCls}>Advance received (₹)</label></dt>
                  <dd className="flex gap-2">
                    <input id="advance" type="number" min="0" step="0.01" inputMode="decimal" value={form.advance} onChange={(e) => set({ advance: e.target.value })} className={inputCls} />
                    <select value={form.advanceMethod} onChange={(e) => set({ advanceMethod: e.target.value })} className={cn(inputCls, 'w-32')} aria-label="Paid by">
                      {PAYMENT_METHODS.map((method) => <option key={method}>{method}</option>)}
                    </select>
                  </dd>
                </div>
                <div>
                  <dt className={labelCls}>Balance due</dt>
                  <dd className="py-2 text-lg font-semibold tabular-nums text-zinc-900">{formatCurrency(Math.max(0, total - advance))}</dd>
                </div>
              </>
            )}
          </dl>
        </section>
      )}

      <div className="flex items-center justify-end gap-3 pb-4">
        <button type="button" onClick={() => router.back()} disabled={saving} className={quietBtn}>Cancel</button>
        <button type="submit" disabled={saving || uploading > 0} className={primaryBtn}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {isEdit ? 'Save changes' : 'Place order'}
        </button>
      </div>
    </form>
  )
}

export function PersonSelect({ id, value, people, empty, onChange, disabled }: {
  id?: string
  value: string
  people: OrderOptions['people']
  empty: string
  onChange: (id: string) => void
  disabled?: boolean
}) {
  return (
    <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      <option value="">{empty}</option>
      {people.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.roleName})</option>)}
    </select>
  )
}

function CustomerSearch({ onPick }: { onPick: (customer: OrderCustomer) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<OrderCustomer[] | null>(null)
  const latest = useRef(0)

  function search(value: string) {
    setQuery(value)
    const request = ++latest.current
    if (value.trim().length < 2) { setResults(null); return }
    setTimeout(async () => {
      if (request !== latest.current) return
      const found = await searchOrderCustomers(value)
      if (request === latest.current) setResults(found)
    }, 250)
  }

  return (
    <div className="mb-4">
      <label htmlFor="customer-search" className={labelCls}>Find a customer</label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input id="customer-search" type="search" value={query} onChange={(e) => search(e.target.value)} placeholder="Name or mobile number, or type a new customer below" className={cn(inputCls, 'pl-9')} autoComplete="off" />
      </div>
      {results && (
        <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1">
          {results.length === 0 && <li className="px-3 py-2 text-sm text-zinc-500">No customer found. Fill in the details below to add one.</li>}
          {results.map((customer) => (
            <li key={customer.id}>
              <button type="button" onClick={() => onPick(customer)} className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-zinc-50">
                <span className="font-medium text-zinc-900">{customer.name}</span>
                <span className="text-xs text-zinc-500">{customer.phone ?? customer.customer_number}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
