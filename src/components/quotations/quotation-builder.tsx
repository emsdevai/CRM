'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { SafeImage as Image } from '@/components/shared/safe-image'
import { toast } from 'sonner'
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  History,
  ImageOff,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  QrCode,
  Search,
  Trash2,
  Truck,
  UserPlus,
  X,
} from 'lucide-react'
import { cn, calcLineItem, formatCurrency } from '@/lib/utils'
import {
  createQuotation,
  searchLeads,
  searchCustomers,
  searchProducts,
  getQuotationDefaults,
  uploadQuotationItemImage,
  type QuotationItemInput,
  getCustomItemCataloguePrice,
} from '@/lib/actions/quotations'
import { computeDocumentTotals } from '@/lib/document-totals'
import { isDay, todayIST } from '@/lib/utils/dates'
import { compressImage } from '@/lib/utils/compress-image'
import { PhotoButtons } from '@/components/quotations/item-photo'
import {
  DocumentChargesFields,
  DocumentTotalsBox,
  TermsField,
  EMPTY_CHARGES,
  chargesToInput,
  resolveTaxChoice,
  termsToInput,
  type ChargesValue,
} from '@/components/shared/document-charges'
import { getProductByBarcode } from '@/lib/actions/inventory'
import { createLead } from '@/lib/actions/leads'
import { LeadForm } from '@/components/leads/lead-form'
import type { LeadFormValues } from '@/lib/validations'
import * as Dialog from '@radix-ui/react-dialog'
import { getActiveOffers } from '@/lib/actions/offers'
import { bestOffer, offerDiscountPct } from '@/lib/offers'
import { highestDiscount, MANAGER_APPROVAL_LIMIT } from '@/lib/quotation-rules'
import { QuotationStageBadge } from '@/components/shared/status-badge'
import { StageBadge } from '@/components/shared/status-badge'
import type { Lead, Customer, Product, LeadStage, Offer } from '@/lib/types/database'

// =============================================================================
// Types
// =============================================================================

interface QuoteItem {
  id: string // local temp id
  product_id: string | null
  is_custom: boolean
  name: string
  /** Shown under the product name on the quotation; typed or edited per line. */
  description: string
  sku: string
  hsn_code: string
  image_url: string
  unit_price: number
  /** The product's catalogue price, to show when a lower price needs approval. */
  catalogue_price?: number
  qty: number
  discount_pct: number
  gst_pct: number
  applied_offer_title?: string // set when an offer pre-fills the discount
  // calculated
  line_base: number
  line_discount: number
  taxable: number
  gst_amt: number
  line_total: number
}

interface DiscountRule {
  min_pct: number
  max_pct: number
  requires_approval_above: number
}

interface Props {
  leadId?: string
  customerId?: string
  onSuccess: (quotationId: string) => void
  discountRule: DiscountRule
  /** Keeps one person's unsaved quotation apart from another's on a shared device. */
  userId?: string
}

type EditablePatch = Partial<Pick<QuoteItem, 'qty' | 'unit_price' | 'discount_pct' | 'gst_pct' | 'description' | 'image_url'>>

// An unfinished quotation is kept in this browser so that opening another page
// (or a phone putting the tab to sleep) does not wipe what was typed.
const DRAFT_VERSION = 1
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const draftKey = (userId?: string) => `jb:new-quotation-draft:v${DRAFT_VERSION}:${userId ?? 'anon'}`

interface StoredDraft {
  savedAt: number
  mode: 'lead' | 'customer' | 'walkin'
  selectedLead: Lead | null
  selectedCustomer: Customer | null
  notes: string
  freightCharges: number
  charges: ChargesValue
  terms: string | null
  items: QuoteItem[]
  /** Set only when it was changed; otherwise the quotation is dated the day it is saved. */
  quotationDate?: string | null
  /** A custom item being typed that has not been added yet. */
  customForm?: CustomItemFormState | null
}

// =============================================================================
// Helpers
// =============================================================================

function makeId() {
  return Math.random().toString(36).slice(2, 10)
}

function buildQuoteItem(overrides: Partial<QuoteItem> = {}): QuoteItem {
  const base: QuoteItem = {
    id: makeId(),
    product_id: null,
    is_custom: false,
    name: '',
    description: '',
    sku: '',
    hsn_code: '',
    image_url: '',
    unit_price: 0,
    qty: 1,
    discount_pct: 0,
    gst_pct: 18,
    line_base: 0,
    line_discount: 0,
    taxable: 0,
    gst_amt: 0,
    line_total: 0,
    ...overrides,
  }
  const calc = calcLineItem(base.qty, base.unit_price, base.discount_pct, base.gst_pct)
  return { ...base, ...calc }
}

function recalcItem(item: QuoteItem): QuoteItem {
  const calc = calcLineItem(item.qty, item.unit_price, item.discount_pct, item.gst_pct)
  return { ...item, ...calc }
}

// =============================================================================
// Sub-components
// =============================================================================

function Combobox<T extends { id: string; name: string }>({
  placeholder,
  selected,
  results,
  query,
  open,
  onQueryChange,
  onOpen,
  onClose,
  onSelect,
  renderItem,
}: {
  placeholder: string
  selected: T | null
  results: T[]
  query: string
  open: boolean
  onQueryChange: (q: string) => void
  onOpen: () => void
  onClose: () => void
  onSelect: (item: T) => void
  renderItem: (item: T) => React.ReactNode
}) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [onClose])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={open ? onClose : onOpen}
        className={cn(
          'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-sm',
          'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700',
          'hover:border-zinc-300 dark:hover:border-zinc-600 transition-colors',
          'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
        )}
      >
        <span className={cn(selected ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-400')}>
          {selected ? selected.name : placeholder}
        </span>
        <ChevronDown className={cn('w-4 h-4 text-zinc-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg">
          <div className="p-2 border-b border-zinc-100 dark:border-zinc-800">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Search..."
                className={cn(
                  'w-full pl-8 pr-3 py-1.5 text-sm rounded-md',
                  'bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700',
                  'placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500/40',
                )}
              />
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto p-1">
            {results.length === 0 ? (
              <p className="px-3 py-4 text-center text-sm text-zinc-400">No results found</p>
            ) : (
              results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { onSelect(item); onClose() }}
                  className="w-full text-left px-3 py-2 rounded-md text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                >
                  {renderItem(item)}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// =============================================================================
// Product picker — a full-height sheet on phones, a tall dialog on larger screens,
// so the list is never clipped by the card it was opened from.
// =============================================================================

function ProductPickerDialog({
  open,
  onClose,
  onAdd,
}: {
  open: boolean
  onClose: () => void
  onAdd: (product: Product) => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [added, setAdded] = useState<Record<string, number>>({})
  const requestRef = useRef(0)

  useEffect(() => {
    if (!open) return
    // Only the newest search may fill the list (answers can arrive out of order).
    const request = ++requestRef.current
    setLoading(true)
    const timer = setTimeout(() => {
      searchProducts(query).then((data) => {
        if (request !== requestRef.current) return
        setResults(data)
        setLoading(false)
      })
    }, query ? 220 : 0)
    return () => clearTimeout(timer)
  }, [query, open])

  useEffect(() => {
    if (open) {
      setQuery('')
      setAdded({})
    }
  }, [open])

  const addedCount = Object.values(added).reduce((sum, n) => sum + n, 0)

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-2xl bg-white dark:bg-zinc-900 shadow-xl',
            'h-[92dvh]',
            'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
            'sm:w-full sm:max-w-2xl sm:h-[85vh] sm:rounded-2xl',
          )}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-700 flex-none">
            <div>
              <Dialog.Title className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Add Product
              </Dialog.Title>
              <Dialog.Description className="text-xs text-zinc-500 mt-0.5">
                Tap a product to add it. You can add several before closing.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                className="p-2 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex-none">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or SKU…"
                className={cn(
                  'w-full pl-9 pr-3 py-2.5 text-base sm:text-sm rounded-lg',
                  'bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700',
                  'placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30',
                )}
              />
              {loading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-zinc-400" />}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2">
            {loading && results.length === 0 ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
              </div>
            ) : results.length === 0 ? (
              <p className="px-3 py-16 text-center text-sm text-zinc-400">No products found</p>
            ) : (
              results.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => {
                    onAdd(product)
                    setAdded((prev) => ({ ...prev, [product.id]: (prev[product.id] ?? 0) + 1 }))
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 active:bg-zinc-100 transition-colors text-left"
                >
                  <div className="w-14 h-14 rounded-lg bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex-none flex items-center justify-center">
                    {product.image_url ? (
                      <Image
                        src={product.image_url}
                        alt=""
                        width={56}
                        height={56}
                        className="object-cover w-full h-full"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-zinc-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 break-words leading-snug">{product.name}</p>
                    <p className="text-xs text-zinc-500 mt-0.5">{product.sku} · GST {product.gst_pct}% · Stock {product.stock}</p>
                  </div>
                  <div className="text-right flex-none">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(product.price)}
                    </p>
                    {added[product.id] ? (
                      <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 mt-0.5">
                        <Check className="w-3 h-3" /> Added{added[product.id] > 1 ? ` ×${added[product.id]}` : ''}
                      </p>
                    ) : (
                      <p className="inline-flex items-center gap-1 text-xs text-blue-600 mt-0.5">
                        <Plus className="w-3 h-3" /> Add
                      </p>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-zinc-200 dark:border-zinc-700 flex-none">
            <p className="text-sm text-zinc-500">
              {addedCount > 0 ? `${addedCount} added to the quotation` : 'Nothing added yet'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
            >
              Done
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

// =============================================================================
// Custom item form
// =============================================================================

interface CustomItemFormState {
  name: string
  description: string
  image_url: string
  unit_price: string
  qty: string
  gst_pct: string
}

const EMPTY_CUSTOM_ITEM: CustomItemFormState = {
  name: '', description: '', image_url: '', unit_price: '', qty: '1', gst_pct: '18',
}

/** What is typed lives in the builder, which keeps it with the unfinished quotation. */
function CustomItemForm({
  form,
  setForm,
  onAdd,
  onCancel,
}: {
  form: CustomItemFormState
  setForm: (update: (form: CustomItemFormState) => CustomItemFormState) => void
  onAdd: (item: Pick<QuoteItem, 'name' | 'description' | 'image_url' | 'unit_price' | 'qty' | 'discount_pct' | 'gst_pct'>) => void
  onCancel: () => void
}) {
  const [error, setError] = useState('')

  function handleAdd() {
    if (!form.name.trim()) { setError('Item name is required'); return }
    const price = parseFloat(form.unit_price)
    if (!price || price <= 0) { setError('Enter a valid price'); return }
    onAdd({
      name: form.name.trim(),
      description: form.description.trim(),
      image_url: form.image_url,
      unit_price: price,
      qty: Math.max(1, parseInt(form.qty) || 1),
      discount_pct: 0,
      gst_pct: Number.isFinite(parseFloat(form.gst_pct)) ? parseFloat(form.gst_pct) : 18,
    })
  }

  return (
    <div className="border border-blue-200 dark:border-blue-900/60 rounded-xl p-4 bg-blue-50/50 dark:bg-blue-950/20">
      <h4 className="text-sm font-medium text-zinc-900 dark:text-zinc-100 mb-3">Add Custom Item</h4>
      <div className="grid grid-cols-12 gap-3">
        <div className="col-span-12 sm:col-span-5">
          <label className="block text-xs text-zinc-500 mb-1">Item name *</label>
          <input
            autoFocus
            type="text"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Custom 3-seater sofa"
            className="w-full px-3 py-1.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <div className="col-span-3 sm:col-span-2">
          <label className="block text-xs text-zinc-500 mb-1">Qty</label>
          <input
            type="number"
            min="1"
            value={form.qty}
            onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))}
            className="w-full px-3 py-1.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <div className="col-span-5 sm:col-span-3">
          <label className="block text-xs text-zinc-500 mb-1">Unit Price (₹)</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={form.unit_price}
            onChange={(e) => setForm((f) => ({ ...f, unit_price: e.target.value }))}
            placeholder="0"
            className="w-full px-3 py-1.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <div className="col-span-4 sm:col-span-2">
          <label className="block text-xs text-zinc-500 mb-1">GST %</label>
          <select
            value={form.gst_pct}
            onChange={(e) => setForm((f) => ({ ...f, gst_pct: e.target.value }))}
            className="w-full px-2 py-1.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <option value="0">0%</option>
            <option value="5">5%</option>
            <option value="12">12%</option>
            <option value="18">18%</option>
            <option value="28">28%</option>
          </select>
        </div>
      </div>
      <div className="mt-3">
        <label className="block text-xs text-zinc-500 mb-1">Description (shown on the quotation)</label>
        <textarea
          rows={2}
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="Size, colour, material, finish…"
          className="w-full px-3 py-1.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-y"
        />
      </div>
      <div className="mt-3">
        <label className="block text-xs text-zinc-500 mb-1.5">Photo (optional) — a picture the customer sent, or one taken now</label>
        <div className="flex items-center gap-3">
          {form.image_url && (
            <div className="w-16 h-16 rounded-lg overflow-hidden bg-zinc-100 dark:bg-zinc-800 flex-none">
              <Image src={form.image_url} alt="" width={64} height={64} className="object-cover w-full h-full" />
            </div>
          )}
          <PhotoButtons imageUrl={form.image_url} onChange={(url) => setForm((f) => ({ ...f, image_url: url }))} />
        </div>
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2 mt-3">
        <button
          type="button"
          onClick={handleAdd}
          className="px-4 py-1.5 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
        >
          Add Item
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-1.5 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

// =============================================================================
// Main QuotationBuilder
// =============================================================================

export default function QuotationBuilder({
  leadId: initialLeadId,
  customerId: initialCustomerId,
  onSuccess,
  discountRule,
  userId,
}: Props) {
  // ─── Recipient mode ───────────────────────────────────────────────────────
  const [mode, setMode] = useState<'lead' | 'customer' | 'walkin'>(
    initialCustomerId ? 'customer' : 'lead',
  )

  // ─── Lead selection ───────────────────────────────────────────────────────
  const [leadOpen, setLeadOpen] = useState(false)
  const [leadQuery, setLeadQuery] = useState('')
  const [leadResults, setLeadResults] = useState<Lead[]>([])
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null)

  // ─── Customer selection ───────────────────────────────────────────────────
  const [customerOpen, setCustomerOpen] = useState(false)
  const [customerQuery, setCustomerQuery] = useState('')
  const [customerResults, setCustomerResults] = useState<Customer[]>([])
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)

  // ─── Walk-in ──────────────────────────────────────────────────────────────
  // Walk-in reuses selectedLead for storage; this dialog creates a new lead.
  const [walkinSheetOpen, setWalkinSheetOpen] = useState(false)
  const [walkinLoading, setWalkinLoading] = useState(false)

  // ─── Notes ────────────────────────────────────────────────────────────────
  const [notes, setNotes] = useState('')

  // ─── Date (null = today, whenever it is saved) ───────────────────────────
  const [quotationDate, setQuotationDate] = useState<string | null>(null)

  // ─── Product search ───────────────────────────────────────────────────────
  const [productSearchOpen, setProductSearchOpen] = useState(false)
  const productAnchorRef = useRef<HTMLDivElement>(null)

  // ─── Custom item form ─────────────────────────────────────────────────────
  // null = closed
  const [customForm, setCustomForm] = useState<CustomItemFormState | null>(null)
  const updateCustomForm = useCallback(
    (update: (form: CustomItemFormState) => CustomItemFormState) => setCustomForm((form) => (form ? update(form) : form)),
    [],
  )

  // ─── Line items ───────────────────────────────────────────────────────────
  const [items, setItems] = useState<QuoteItem[]>([])

  // ─── Saving ───────────────────────────────────────────────────────────────
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null)

  // ─── Freight charges ─────────────────────────────────────────────────────
  const [freightCharges, setFreightCharges] = useState(0)

  // ─── Extra charges + GST type ─────────────────────────────────────────────
  const [charges, setCharges] = useState<ChargesValue>(EMPTY_CHARGES)

  // ─── Terms (null = still the company's standard terms) ────────────────────
  const [standardTerms, setStandardTerms] = useState('')
  const [sellerGstin, setSellerGstin] = useState('')
  const [terms, setTerms] = useState<string | null>(null)
  useEffect(() => {
    getQuotationDefaults().then((defaults) => {
      setStandardTerms(defaults.standardTerms)
      setSellerGstin(defaults.sellerGstin)
    })
  }, [])

  // ─── Unsaved quotation kept in this browser ───────────────────────────────
  const [draftReady, setDraftReady] = useState(false)
  const [draftRestored, setDraftRestored] = useState(false)

  // ─── Scanner ──────────────────────────────────────────────────────────────
  const [scannerOpen, setScannerOpen] = useState(false)
  const [scannerActive, setScannerActive] = useState(false)
  const [scannerError, setScannerError] = useState<string | null>(null)
  const scannerRef = useRef<{ clear: () => Promise<void> } | null>(null)

  // ─── Active offers (fetched once on mount) ────────────────────────────────
  const [activeOffers, setActiveOffers] = useState<Offer[]>([])
  useEffect(() => {
    getActiveOffers().then(({ data }) => setActiveOffers(data ?? []))
  }, [])

  // ─── Lead search debounce ─────────────────────────────────────────────────
  useEffect(() => {
    if (!leadOpen) return
    const timer = setTimeout(() => {
      searchLeads(leadQuery).then(setLeadResults)
    }, 200)
    return () => clearTimeout(timer)
  }, [leadQuery, leadOpen])

  useEffect(() => {
    if (leadOpen) searchLeads('').then(setLeadResults)
  }, [leadOpen])

  // ─── Customer search debounce ─────────────────────────────────────────────
  useEffect(() => {
    if (!customerOpen) return
    const timer = setTimeout(() => {
      searchCustomers(customerQuery).then(setCustomerResults)
    }, 200)
    return () => clearTimeout(timer)
  }, [customerQuery, customerOpen])

  useEffect(() => {
    if (customerOpen) searchCustomers('').then(setCustomerResults)
  }, [customerOpen])

  // ─── Bring back an unfinished quotation ───────────────────────────────────
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey(userId))
      const draft = raw ? (JSON.parse(raw) as StoredDraft) : null
      const fresh = draft && Date.now() - Number(draft.savedAt) < DRAFT_MAX_AGE_MS
      // A lead or customer named in the link wins: only restore a draft made for them.
      const sameRecipient =
        (!initialLeadId && !initialCustomerId) ||
        (initialLeadId && draft?.selectedLead?.id === initialLeadId) ||
        (initialCustomerId && draft?.selectedCustomer?.id === initialCustomerId)
      if (draft && fresh && sameRecipient && Array.isArray(draft.items)) {
        const hasContent =
          draft.items.length > 0 || Boolean(draft.customForm) || Boolean(draft.quotationDate) || Boolean(draft.notes) || Boolean(draft.selectedLead) || Boolean(draft.selectedCustomer)
        if (hasContent) {
          setMode(draft.mode === 'customer' || draft.mode === 'walkin' ? draft.mode : 'lead')
          setSelectedLead(draft.selectedLead ?? null)
          setSelectedCustomer(draft.selectedCustomer ?? null)
          setNotes(typeof draft.notes === 'string' ? draft.notes : '')
          setFreightCharges(Math.max(0, Number(draft.freightCharges) || 0))
          setCharges({ ...EMPTY_CHARGES, ...(draft.charges ?? {}) })
          setTerms(typeof draft.terms === 'string' ? draft.terms : null)
          setItems(draft.items.map((item) => recalcItem({ ...buildQuoteItem(), ...item })))
          setQuotationDate(isDay(draft.quotationDate) ? draft.quotationDate : null)
          setCustomForm(draft.customForm ? { ...EMPTY_CUSTOM_ITEM, ...draft.customForm } : null)
          setDraftRestored(draft.items.length > 0 || Boolean(draft.customForm))
        }
      }
    } catch {
      // unreadable draft: start with an empty form
    }
    setDraftReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const saveDraftRef = useRef<() => void>(() => {})
  useEffect(() => {
    if (!draftReady) return
    const save = () => {
      try {
        const empty =
          items.length === 0 && !notes && !selectedLead && !selectedCustomer &&
          !freightCharges && !charges.extraCharges && terms === null && !quotationDate && !customForm
        if (empty) {
          window.localStorage.removeItem(draftKey(userId))
          return
        }
        const draft: StoredDraft = {
          savedAt: Date.now(), mode, selectedLead, selectedCustomer, notes, freightCharges, charges, terms, items,
          quotationDate, customForm,
        }
        window.localStorage.setItem(draftKey(userId), JSON.stringify(draft))
      } catch {
        // storage full or blocked: the form still works, it just is not kept
      }
    }
    saveDraftRef.current = save
    const timer = setTimeout(save, 300)
    return () => clearTimeout(timer)
  }, [draftReady, userId, mode, selectedLead, selectedCustomer, notes, freightCharges, charges, terms, items, quotationDate, customForm])

  // Leaving (another page, tab or app) within that short wait must not lose the last words typed.
  useEffect(() => {
    const saveNow = () => saveDraftRef.current()
    const onHidden = () => { if (document.visibilityState === 'hidden') saveNow() }
    window.addEventListener('pagehide', saveNow)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('pagehide', saveNow)
      document.removeEventListener('visibilitychange', onHidden)
      saveNow()
    }
  }, [])

  function discardDraft() {
    setItems([])
    setQuotationDate(null)
    setCustomForm(null)
    setNotes('')
    setFreightCharges(0)
    setCharges(EMPTY_CHARGES)
    setTerms(null)
    if (!initialLeadId) setSelectedLead(null)
    if (!initialCustomerId) setSelectedCustomer(null)
    setDraftRestored(false)
    try { window.localStorage.removeItem(draftKey(userId)) } catch { /* nothing to remove */ }
  }

  // ─── Initial selection if ids provided ───────────────────────────────────
  useEffect(() => {
    if (initialLeadId) {
      searchLeads('').then((leads) => {
        const found = leads.find((l) => l.id === initialLeadId)
        if (found) setSelectedLead(found)
      })
    }
    if (initialCustomerId) {
      searchCustomers('').then((customers) => {
        const found = customers.find((c) => c.id === initialCustomerId)
        if (found) setSelectedCustomer(found)
      })
    }
  }, [initialLeadId, initialCustomerId])

  // ─── Totals ───────────────────────────────────────────────────────────────
  const totals = useMemo(
    () =>
      computeDocumentTotals({
        items,
        extraCharges: charges.extraCharges,
        extraChargesGstPct: charges.extraGst ? charges.extraGstPct : 0,
        freight: freightCharges,
      }),
    [items, charges, freightCharges],
  )

  // CGST + SGST or IGST, from the choice on the form or the recipient's state.
  const taxChoice = useMemo(() => {
    const customer = selectedCustomer as (Customer & { gst_number?: string | null; state?: string | null }) | null
    const lead = selectedLead as (Lead & { state?: string | null }) | null
    const buyer = mode === 'customer'
      ? { gstin: customer?.gst_number, state: customer?.state }
      : { gstin: null, state: lead?.state }
    return resolveTaxChoice(charges.taxType, buyer, sellerGstin)
  }, [charges.taxType, mode, selectedCustomer, selectedLead, sellerGstin])

  // ─── Approval detection ───────────────────────────────────────────────────
  // A price below the catalogue counts as discount. The server decides; this only warns.
  const maxItemDiscount = highestDiscount(items)

  const needsManagerApproval =
    maxItemDiscount > 0 && maxItemDiscount > discountRule.requires_approval_above
  const needsAdminApproval = needsManagerApproval && maxItemDiscount > MANAGER_APPROVAL_LIMIT

  // ─── Item mutation helpers ─────────────────────────────────────────────────

  const addProductItem = useCallback((product: Product) => {
    const matchedOffer = bestOffer(activeOffers, product)
    // Cap at user's max allowed discount
    const offerDiscount = matchedOffer
      ? Math.min(offerDiscountPct(matchedOffer, product.price), discountRule.max_pct)
      : 0

    setItems((prev) => [
      ...prev,
      buildQuoteItem({
        product_id: product.id,
        is_custom: false,
        name: product.name,
        description: ((product as Product & { description?: string | null }).description ?? '').trim(),
        sku: product.sku,
        hsn_code: product.hsn_code ?? '',
        image_url: product.image_url ?? '',
        unit_price: product.price,
        catalogue_price: product.price,
        gst_pct: product.gst_pct,
        discount_pct: offerDiscount,
        qty: 1,
        applied_offer_title: matchedOffer && offerDiscount > 0 ? matchedOffer.title : undefined,
      }),
    ])
  }, [activeOffers, discountRule.max_pct])

  const addCustomItem = useCallback((
    data: Pick<QuoteItem, 'name' | 'description' | 'image_url' | 'unit_price' | 'qty' | 'discount_pct' | 'gst_pct'>,
  ) => {
    const item = buildQuoteItem({ ...data, is_custom: true, product_id: null, sku: '' })
    setItems((prev) => [...prev, item])
    setCustomForm(null)
    // A catalogue product typed in by hand is held to its catalogue price.
    void getCustomItemCataloguePrice(data.name)
      .then((price) => {
        if (!price) return
        setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, catalogue_price: price } : i)))
        toast.info(`"${data.name}" is in the catalogue at ${formatCurrency(price)}. A lower price counts as discount.`)
      })
      .catch(() => { /* only a warning: the save checks it again */ })
  }, [])

  const updateItem = useCallback(
    (id: string, patch: EditablePatch) => {
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item
          const merged = { ...item, ...patch }
          // Enforce max discount
          if (merged.discount_pct > discountRule.max_pct) {
            merged.discount_pct = discountRule.max_pct
          }
          return recalcItem(merged)
        }),
      )
    },
    [discountRule.max_pct],
  )

  const removeItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  // ─── Scanner callbacks (declared after addProductItem to avoid TDZ) ───────
  const startScanner = useCallback(async () => {
    setScannerError(null)
    try {
      const { Html5Qrcode } = await import('html5-qrcode')
      const qrCode = new Html5Qrcode('qb-qr-reader')
      await qrCode.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async (decodedText) => {
          await qrCode.stop().catch(() => {})
          scannerRef.current = null
          setScannerActive(false)
          setScannerOpen(false)
          const { data, error } = await getProductByBarcode(decodedText.trim())
          if (error || !data) {
            toast.error(error ?? 'Product not found for this QR code')
          } else {
            addProductItem(data)
            toast.success(`Added: ${data.name}`)
          }
        },
        () => {},
      )
      scannerRef.current = { clear: () => qrCode.stop() }
      setScannerActive(true)
    } catch (err) {
      setScannerError(err instanceof Error ? err.message : 'Failed to start camera')
      setScannerActive(false)
    }
  }, [addProductItem])

  const stopScanner = useCallback(async () => {
    if (scannerRef.current) {
      await scannerRef.current.clear().catch(() => {})
      scannerRef.current = null
    }
    setScannerActive(false)
  }, [])

  useEffect(() => {
    return () => { if (scannerRef.current) scannerRef.current.clear().catch(() => {}) }
  }, [])

  // ─── Submit handlers ──────────────────────────────────────────────────────

  async function handleWalkinSubmit(values: LeadFormValues) {
    setWalkinLoading(true)
    const { data: lead, error } = await createLead({
      ...values,
      stage: 'New',
      source: values.source ?? 'Walk-in',
    })
    if (error || !lead) {
      toast.error(error ?? 'Failed to create walk-in lead')
      setWalkinLoading(false)
      return
    }
    setSelectedLead(lead)
    setWalkinSheetOpen(false)
    setWalkinLoading(false)
    toast.success(`Walk-in lead created: ${lead.name}`)
  }

  async function handleSubmit(asDraft: boolean) {
    // Validate recipient
    if (mode === 'lead' && !selectedLead?.id) {
      toast.error('Please select a lead'); return
    }
    if (mode === 'customer' && !selectedCustomer?.id) {
      toast.error('Please select a customer'); return
    }
    if (mode === 'walkin' && !selectedLead?.id) {
      toast.error('Please register or select a walk-in lead'); return
    }
    if (items.length === 0) {
      toast.error('Add at least one product or custom item'); return
    }
    if (customForm?.name.trim()) {
      toast.error(`"${customForm.name.trim()}" is typed but not added yet. Press Add Item, or Cancel it.`); return
    }

    setSaving(asDraft ? 'draft' : 'submit')

    // For both 'lead' and 'walkin' modes selectedLead holds the lead
    const resolvedLeadId: string | null =
      (mode === 'lead' || mode === 'walkin') ? (selectedLead?.id ?? null) : null
    const resolvedCustomerId: string | null = mode === 'customer' ? (selectedCustomer?.id ?? null) : null

    const itemInputs: QuotationItemInput[] = items.map((item) => ({
      product_id: item.product_id ?? undefined,
      is_custom: item.is_custom,
      custom_description: item.description.trim(),
      name: item.name,
      sku: item.sku ?? undefined,
      image_url: item.image_url || undefined,
      qty: item.qty,
      unit_price: item.unit_price,
      discount_pct: item.discount_pct,
      gst_pct: item.gst_pct,
    }))

    const result = await createQuotation({
      lead_id: resolvedLeadId,
      customer_id: resolvedCustomerId,
      items: itemInputs,
      notes: notes || undefined,
      quotation_date: quotationDate,
      freight_charges: freightCharges || undefined,
      ...chargesToInput(charges),
      terms: termsToInput(terms ?? standardTerms, standardTerms),
      asDraft,
    })

    setSaving(null)

    if (result.error) {
      toast.error(result.error)
      return
    }

    // Saved on the server: the copy kept in this browser is no longer needed.
    saveDraftRef.current = () => {}
    try { window.localStorage.removeItem(draftKey(userId)) } catch { /* nothing to remove */ }

    toast.success(
      asDraft
        ? 'Quotation saved as draft'
        : result.data!.stage === 'Pending Approval'
          ? 'Quotation submitted for approval'
          : 'Quotation created successfully',
    )
    onSuccess(result.data!.id)
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {draftRestored && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/20 px-4 py-3">
          <p className="flex items-center gap-2 text-sm text-blue-800 dark:text-blue-300">
            <History className="w-4 h-4 flex-none" />
            Your unfinished quotation is back, exactly as you left it.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={discardDraft}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
            >
              Start a new one
            </button>
            <button
              type="button"
              onClick={() => setDraftRestored(false)}
              className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Header info ─────────────────────────────────────────────── */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Recipient
          </h3>
          <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => { setMode('lead'); setSelectedCustomer(null) }}
              className={cn(
                'px-3 py-1.5 font-medium transition-colors',
                mode === 'lead'
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              Lead
            </button>
            <button
              type="button"
              onClick={() => { setMode('customer'); setSelectedLead(null) }}
              className={cn(
                'px-3 py-1.5 font-medium transition-colors',
                mode === 'customer'
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              Customer
            </button>
            <button
              type="button"
              onClick={() => { setMode('walkin'); setSelectedLead(null); setSelectedCustomer(null) }}
              className={cn(
                'flex items-center gap-1 px-3 py-1.5 font-medium transition-colors',
                mode === 'walkin'
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              <UserPlus className="w-3 h-3" />
              Walk-in
            </button>
          </div>
        </div>

        {mode === 'lead' ? (
          <div>
            <label className="block text-xs font-medium text-zinc-500 mb-1.5">
              Select Lead *
            </label>
            <Combobox<Lead>
              placeholder="Search and select a lead..."
              selected={selectedLead}
              results={leadResults}
              query={leadQuery}
              open={leadOpen}
              onQueryChange={setLeadQuery}
              onOpen={() => setLeadOpen(true)}
              onClose={() => setLeadOpen(false)}
              onSelect={setSelectedLead}
              renderItem={(lead) => (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{lead.name}</span>
                    {lead.phone && (
                      <span className="ml-2 text-zinc-400">{lead.phone}</span>
                    )}
                  </div>
                  <StageBadge stage={lead.stage as LeadStage} />
                </div>
              )}
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium text-zinc-500 mb-1.5">
              Select Customer *
            </label>
            <Combobox<Customer>
              placeholder="Search and select a customer..."
              selected={selectedCustomer}
              results={customerResults}
              query={customerQuery}
              open={customerOpen}
              onQueryChange={setCustomerQuery}
              onOpen={() => setCustomerOpen(true)}
              onClose={() => setCustomerOpen(false)}
              onSelect={setSelectedCustomer}
              renderItem={(customer) => (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{customer.name}</span>
                    {customer.customer_number && (
                      <span className="ml-2 text-xs text-zinc-400">#{customer.customer_number}</span>
                    )}
                  </div>
                  {customer.phone && (
                    <span className="text-xs text-zinc-400">{customer.phone}</span>
                  )}
                </div>
              )}
            />
          </div>
        )}

        {/* Walk-in — mirrors the Scan & Quote walk-in flow */}
        {mode === 'walkin' && (
          <div>
            {selectedLead ? (
              /* Selected walk-in lead chip */
              <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0">
                  <span className="text-white text-xs font-bold">
                    {selectedLead.name.charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-blue-900 dark:text-blue-100 truncate">
                    {selectedLead.name}
                  </p>
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    Walk-in lead
                    {selectedLead.phone ? ` · ${selectedLead.phone}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLead(null)}
                  className="p-1 text-blue-400 hover:text-blue-700 flex-shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              /* No lead selected yet */
              <div className="space-y-2">
                {/* Register new walk-in */}
                <button
                  type="button"
                  onClick={() => setWalkinSheetOpen(true)}
                  className={cn(
                    'w-full flex items-center gap-3 px-4 py-3.5 rounded-xl',
                    'border-2 border-dashed border-zinc-300 dark:border-zinc-700',
                    'hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/20',
                    'transition-colors text-left',
                  )}
                >
                  <UserPlus className="w-5 h-5 text-zinc-400 flex-shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      Register New Walk-in Lead
                    </p>
                    <p className="text-xs text-zinc-400">
                      Enter name, phone, categories, demographics…
                    </p>
                  </div>
                </button>

                {/* Divider */}
                <div className="flex items-center gap-2">
                  <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-700" />
                  <span className="text-xs text-zinc-400">or search existing lead</span>
                  <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-700" />
                </div>

                {/* Reuse lead combobox */}
                <Combobox<Lead>
                  placeholder="Search leads by name or phone…"
                  selected={selectedLead}
                  results={leadResults}
                  query={leadQuery}
                  open={leadOpen}
                  onQueryChange={setLeadQuery}
                  onOpen={() => setLeadOpen(true)}
                  onClose={() => setLeadOpen(false)}
                  onSelect={setSelectedLead}
                  renderItem={(lead) => (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">{lead.name}</span>
                        {lead.phone && <span className="ml-2 text-zinc-400">{lead.phone}</span>}
                      </div>
                      <StageBadge stage={lead.stage as LeadStage} />
                    </div>
                  )}
                />
              </div>
            )}
          </div>
        )}

        <div>
          <label htmlFor="quotation-date" className="block text-xs font-medium text-zinc-500 mb-1.5">
            Quotation date
          </label>
          <input
            id="quotation-date"
            type="date"
            value={quotationDate ?? todayIST()}
            onChange={(e) => setQuotationDate(e.target.value && e.target.value !== todayIST() ? e.target.value : null)}
            className={cn(
              'w-44 px-3 py-2 text-sm rounded-lg border',
              'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100',
              'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
            )}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 mb-1.5">
            Notes (optional)
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Any notes or special instructions..."
            className={cn(
              'w-full px-3 py-2 text-sm rounded-lg border resize-none',
              'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
              'placeholder:text-zinc-400 text-zinc-900 dark:text-zinc-100',
              'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
            )}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-500 mb-1.5">
            <span className="flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5" />
              Freight / Delivery Charges (optional)
            </span>
          </label>
          <div className="relative w-40">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-400">₹</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={freightCharges || ''}
              onChange={(e) => setFreightCharges(parseFloat(e.target.value) || 0)}
              placeholder="0"
              className={cn(
                'w-full pl-7 pr-3 py-2 text-sm rounded-lg border',
                'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
                'placeholder:text-zinc-400 text-zinc-900 dark:text-zinc-100',
                'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
              )}
            />
          </div>
        </div>

        <DocumentChargesFields value={charges} onChange={setCharges} resolved={taxChoice} />
      </div>

      {/* ── Line items ──────────────────────────────────────────────── */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Line Items
            {items.length > 0 && (
              <span className="ml-2 inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-bold">
                {items.length}
              </span>
            )}
          </h3>
          <p className="text-xs text-zinc-400">
            Max discount: {discountRule.max_pct}%
          </p>
        </div>

        {/* Table */}
        {items.length > 0 && (
          <div className="md:overflow-x-auto">
            {/* A table from tablet size up; on a phone each item is a card, so nothing scrolls sideways. */}
            <table className="w-full max-md:block md:min-w-[920px]">
              <thead className="max-md:hidden">
                <tr className="border-b border-zinc-100 dark:border-zinc-800">
                  <th className="px-4 py-2.5 text-left text-xs font-medium text-zinc-500 w-72">Product &amp; description</th>
                  <th className="px-3 py-2.5 text-left text-xs font-medium text-zinc-500 w-24">HSN</th>
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-zinc-500 w-20">Qty</th>
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-zinc-500 w-28">Unit Price</th>
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-zinc-500 w-24">Disc%</th>
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-zinc-500 w-20">GST%</th>
                  <th className="px-3 py-2.5 text-right text-xs font-medium text-zinc-500 w-28">Line Total</th>
                  <th className="px-3 py-2.5 w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60 max-md:block">
                {items.map((item) => (
                  <LineItemRow
                    key={item.id}
                    item={item}
                    maxDiscountPct={discountRule.max_pct}
                    onUpdate={(patch) => updateItem(item.id, patch)}
                    onRemove={() => removeItem(item.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {items.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <Package className="w-8 h-8 text-zinc-300 dark:text-zinc-600 mb-2" />
            <p className="text-sm text-zinc-500">No items added yet</p>
            <p className="text-xs text-zinc-400 mt-0.5">
              Add products from inventory or create custom items
            </p>
          </div>
        )}

        {/* Add buttons + custom form */}
        <div className="px-5 py-4 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
          <div className="relative flex items-center gap-2 flex-wrap" ref={productAnchorRef}>
            <button
              type="button"
              onClick={() => { setProductSearchOpen(true) }}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border transition-colors',
                'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300',
                'hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Product
            </button>
            <button
              type="button"
              onClick={() => { setScannerOpen(true); setScannerError(null) }}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border transition-colors',
                'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300',
                'hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              <QrCode className="w-3.5 h-3.5" />
              Scan QR Code
            </button>
            <button
              type="button"
              onClick={() => { setCustomForm((form) => form ?? EMPTY_CUSTOM_ITEM); setProductSearchOpen(false) }}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border transition-colors',
                'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300',
                'hover:bg-zinc-50 dark:hover:bg-zinc-800',
              )}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom Item
            </button>
          </div>

          {customForm && (
            <CustomItemForm
              form={customForm}
              setForm={updateCustomForm}
              onAdd={addCustomItem}
              onCancel={() => setCustomForm(null)}
            />
          )}
        </div>
      </div>

      {/* ── Approval warnings ───────────────────────────────────────── */}
      {needsAdminApproval && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 px-4 py-3">
          <AlertTriangle className="w-4 h-4 text-red-500 flex-none mt-0.5" />
          <p className="text-sm text-red-700 dark:text-red-400">
            <span className="font-semibold">Admin approval required.</span>{' '}
            One or more items are discounted by more than 15%, counting prices below the catalogue. This quotation must be reviewed by an admin before being sent.
          </p>
        </div>
      )}

      {!needsAdminApproval && needsManagerApproval && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 px-4 py-3">
          <AlertTriangle className="w-4 h-4 text-amber-500 flex-none mt-0.5" />
          <p className="text-sm text-amber-700 dark:text-amber-400">
            <span className="font-semibold">Manager approval required.</span>{' '}
            One or more items are discounted beyond your limit, counting prices below the catalogue. This quotation will be submitted for manager approval.
          </p>
        </div>
      )}

      {/* ── Terms ───────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5">
        <TermsField value={terms ?? standardTerms} onChange={setTerms} standardTerms={standardTerms} />
      </div>

      {/* ── Totals summary ──────────────────────────────────────────── */}
      {items.length > 0 && (
        <div className="flex justify-end">
          <DocumentTotalsBox totals={totals} interState={taxChoice.interState} />
        </div>
      )}

      {/* ── Actions ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={() => window.history.back()}
          className="px-4 py-2 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          Cancel
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={saving !== null}
            onClick={() => handleSubmit(true)}
            className={cn(
              'px-4 py-2 text-sm font-medium rounded-lg border transition-colors',
              'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300',
              'hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed',
            )}
          >
            {saving === 'draft' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              'Save as Draft'
            )}
          </button>

          <button
            type="button"
            disabled={saving !== null}
            onClick={() => handleSubmit(false)}
            className={cn(
              'flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg transition-colors',
              needsManagerApproval || needsAdminApproval
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white',
              'disabled:opacity-50 disabled:cursor-not-allowed',
            )}
          >
            {saving === 'submit' && <Loader2 className="w-4 h-4 animate-spin" />}
            {needsManagerApproval || needsAdminApproval
              ? 'Submit for Approval'
              : 'Create & Send'}
          </button>
        </div>
      </div>

      <ProductPickerDialog
        open={productSearchOpen}
        onClose={() => setProductSearchOpen(false)}
        onAdd={addProductItem}
      />

      {/* ── Barcode scanner dialog ───────────────────────────────────── */}
      <Dialog.Root
        open={scannerOpen}
        onOpenChange={(open) => {
          if (!open) stopScanner()
          setScannerOpen(open)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" />
          <Dialog.Content
            className={cn(
              'fixed inset-x-0 bottom-0 z-50 rounded-t-2xl bg-white dark:bg-zinc-900',
              'shadow-xl',
              'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
              'sm:w-full sm:max-w-sm sm:rounded-2xl',
            )}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-700">
              <Dialog.Title className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Scan Product QR Code
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  onClick={stopScanner}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="sr-only">
              Point the camera at the product's QR code to add it to the quotation
            </Dialog.Description>

            <div className="px-5 py-5 space-y-4">
              {/* Camera viewfinder — Html5Qrcode injects a <video> here */}
              <div
                id="qb-qr-reader"
                className="w-full rounded-xl overflow-hidden bg-zinc-900"
                style={{ minHeight: scannerActive ? 280 : 0 }}
              />

              {scannerError && (
                <div className="flex items-center gap-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3 py-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-500 flex-none" />
                  <p className="text-sm text-red-700 dark:text-red-400">{scannerError}</p>
                </div>
              )}

              {!scannerActive ? (
                <button
                  type="button"
                  onClick={startScanner}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
                >
                  <QrCode className="w-4 h-4" />
                  Start Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopScanner}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-700 dark:hover:bg-zinc-600 text-zinc-700 dark:text-zinc-200 text-sm font-medium transition-colors"
                >
                  <X className="w-4 h-4" />
                  Stop Camera
                </button>
              )}
              <p className="text-xs text-center text-zinc-400">
                Point the camera at the QR code on the product&apos;s card
              </p>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* ── Walk-in: Register New Lead dialog ───────────────────────── */}
      <Dialog.Root open={walkinSheetOpen} onOpenChange={setWalkinSheetOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" />
          <Dialog.Content
            className={cn(
              'fixed inset-x-0 bottom-0 z-50 rounded-t-2xl bg-white dark:bg-zinc-900',
              'shadow-xl max-h-[92dvh] overflow-y-auto',
              'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2',
              'sm:w-full sm:max-w-2xl sm:rounded-2xl sm:max-h-[90vh]',
            )}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {/* Drag handle (mobile) */}
            <div className="flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-700">
              <div>
                <Dialog.Title className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Register Walk-in Lead
                </Dialog.Title>
                <Dialog.Description className="text-sm text-zinc-500 mt-0.5">
                  Fill in the customer details below
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="px-5 py-5">
              <LeadForm
                onSubmit={handleWalkinSubmit}
                onCancel={() => setWalkinSheetOpen(false)}
                loading={walkinLoading}
              />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}

// =============================================================================
// LineItemRow — separated for performance
// =============================================================================

function LineItemRow({
  item,
  maxDiscountPct,
  onUpdate,
  onRemove,
}: {
  item: QuoteItem
  maxDiscountPct: number
  onUpdate: (patch: EditablePatch) => void
  onRemove: () => void
}) {
  const discountExceeded = item.discount_pct >= maxDiscountPct && maxDiscountPct < 100

  return (
    <tr className="group hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30 align-top max-md:relative max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-4">
      {/* Product info */}
      <td className="px-4 py-3 max-md:col-span-2 max-md:p-0 max-md:pr-10">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex-none flex items-center justify-center">
            {item.image_url ? (
              <Image
                src={item.image_url}
                alt={item.name}
                width={36}
                height={36}
                className="object-cover w-full h-full"
              />
            ) : item.is_custom ? (
              <span className="text-xs font-bold text-zinc-400">C</span>
            ) : (
              <ImageOff className="w-4 h-4 text-zinc-400" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 break-words">
              {item.name}
            </p>
            {item.sku && (
              <p className="text-xs text-zinc-400">{item.sku}</p>
            )}
            {item.hsn_code && (
              <p className="text-xs text-zinc-400 md:hidden">HSN {item.hsn_code}</p>
            )}
            {item.is_custom && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">
                Custom
              </span>
            )}
          </div>
        </div>
        <textarea
          rows={2}
          value={item.description}
          onChange={(e) => onUpdate({ description: e.target.value })}
          maxLength={600}
          placeholder="Description for the quotation (size, colour, finish…)"
          aria-label={`Description for ${item.name}`}
          className={cn(
            'mt-2 w-full px-2 py-1.5 text-xs rounded-md border resize-y leading-snug',
            'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
            'placeholder:text-zinc-400 text-zinc-700 dark:text-zinc-300',
            'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          )}
        />
        {item.is_custom && (
          <div className="mt-2">
            <PhotoButtons compact imageUrl={item.image_url} onChange={(url) => onUpdate({ image_url: url })} />
          </div>
        )}
      </td>

      {/* HSN */}
      <td className="px-3 py-3 max-md:hidden">
        <span className="text-xs text-zinc-500 font-mono">
          {item.hsn_code || '—'}
        </span>
      </td>

      {/* Qty */}
      <td className="px-3 py-3 max-md:p-0">
        <span className="mb-1 block text-[11px] font-medium text-zinc-500 md:hidden">Qty</span>
        <input
          type="number"
          min="1"
          value={item.qty}
          onChange={(e) => {
            const v = parseInt(e.target.value)
            if (!isNaN(v) && v > 0) onUpdate({ qty: v })
          }}
          className={cn(
            'w-16 max-md:w-full max-md:py-2 text-right px-2 py-1 text-sm rounded-md border',
            'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
            'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          )}
        />
      </td>

      {/* Unit Price */}
      <td className="px-3 py-3 max-md:p-0">
        <span className="mb-1 block text-[11px] font-medium text-zinc-500 md:hidden">Unit price (₹)</span>
        <input
          type="number"
          min="0"
          step="0.01"
          value={item.unit_price}
          onChange={(e) => {
            const v = parseFloat(e.target.value)
            if (!isNaN(v) && v >= 0) onUpdate({ unit_price: v })
          }}
          className={cn(
            'w-24 max-md:w-full max-md:py-2 text-right px-2 py-1 text-sm rounded-md border',
            'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
            'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          )}
        />
      </td>

      {/* Discount% */}
      <td className="px-3 py-3 max-md:p-0">
        <span className="mb-1 block text-[11px] font-medium text-zinc-500 md:hidden">Discount</span>
        <div className="relative">
          <input
            type="number"
            min="0"
            max={maxDiscountPct}
            step="0.5"
            value={item.discount_pct}
            onChange={(e) => {
              let v = parseFloat(e.target.value)
              if (isNaN(v)) v = 0
              if (v > maxDiscountPct) v = maxDiscountPct
              onUpdate({ discount_pct: v })
            }}
            className={cn(
              'w-20 max-md:w-full max-md:py-2 text-right px-2 py-1 text-sm rounded-md border pr-6',
              discountExceeded
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30'
                : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
              'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
            )}
          />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400 pointer-events-none">
            %
          </span>
        </div>
        {item.applied_offer_title && item.discount_pct > 0 && (
          <p className="text-[10px] text-emerald-600 mt-0.5 truncate max-w-[80px]" title={item.applied_offer_title}>
            🏷 {item.applied_offer_title}
          </p>
        )}
      </td>

      {/* GST% */}
      <td className="px-3 py-3 max-md:p-0">
        <span className="mb-1 block text-[11px] font-medium text-zinc-500 md:hidden">GST</span>
        <select
          value={item.gst_pct}
          onChange={(e) => onUpdate({ gst_pct: parseFloat(e.target.value) })}
          className={cn(
            'w-16 max-md:w-full max-md:py-2 text-right px-1 py-1 text-sm rounded-md border appearance-none',
            'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900',
            'focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          )}
        >
          <option value="0">0%</option>
          <option value="5">5%</option>
          <option value="12">12%</option>
          <option value="18">18%</option>
          <option value="28">28%</option>
        </select>
      </td>

      {/* Line Total */}
      <td className="px-3 py-3 text-right max-md:col-span-2 max-md:flex max-md:items-center max-md:justify-between max-md:border-t max-md:border-zinc-100 max-md:p-0 max-md:pt-3">
        <span className="text-xs font-medium text-zinc-500 md:hidden">Line total</span>
        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {formatCurrency(item.line_total)}
        </span>
      </td>

      {/* Remove */}
      <td className="px-3 py-3 max-md:absolute max-md:right-2 max-md:top-2 max-md:p-0">
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.name}`}
          className="sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity p-1 rounded-md hover:bg-red-50 dark:hover:bg-red-950/30 text-zinc-400 hover:text-red-500"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  )
}
