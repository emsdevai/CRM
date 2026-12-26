'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { changeList } from '@/lib/actions/setup'
import { BUILT_IN_PRODUCT_TYPES, LIST_LABELS, type ListChange, type ListKind, type Lists } from '@/lib/lists'
import { useLists } from '@/components/providers/app-settings'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { inputCls, primaryBtn, quietBtn } from '@/components/orders/order-bits'
import { cn } from '@/lib/utils'

type Save = (change: ListChange, done: string) => Promise<boolean>

/** Admin → Lists: what the drop-downs offer everywhere in the app. */
export function ListsTab() {
  const router = useRouter()
  const saved = useLists()
  const [lists, setLists] = useState<Lists>(saved)
  const [busy, start] = useTransition()

  const save: Save = (change, done) =>
    new Promise((resolve) => {
      start(async () => {
        const { data, error } = await changeList(change)
        if (!data) { toast.error(error ?? 'Not saved'); resolve(false); return }
        setLists(data)
        toast.success(done)
        router.refresh()
        resolve(true)
      })
    })

  return (
    <div className="space-y-5">
      <p className="text-sm text-zinc-500">
        These are the choices people see in every form. Renaming one also renames it on the products and leads that use it. Removing one only takes it off the list; nothing already saved is changed. You can also ask the assistant, for example “add Dining Set under Dining”.
      </p>

      <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-zinc-900">Categories</h2>
        <p className="mb-4 text-xs text-zinc-500">The GST is what a new product in the category starts with. You can still change it on each product.</p>
        <div className="space-y-4">
          {lists.categories.map((category) => (
            <div key={category.name} className="rounded-lg border border-zinc-200 p-3">
              <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                <EditableName kind="category" name={category.name} save={save} busy={busy} strong />
                <GstField key={category.gst} category={category.name} gst={category.gst} save={save} busy={busy} />
              </div>
              <Entries kind="subcategory" category={category.name} names={category.subcategories} save={save} busy={busy} />
            </div>
          ))}
        </div>
        <AddEntry kind="category" save={save} busy={busy} className="mt-4" />
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {([
          ['material', 'Materials', lists.materials],
          ['product_type', 'Product types', lists.productTypes],
          ['lead_source', 'Where leads come from', lists.leadSources],
        ] as const).map(([kind, title, names]) => (
          <section key={kind} className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">{title}</h2>
            <Entries kind={kind} names={names} save={save} busy={busy} />
          </section>
        ))}
      </div>
    </div>
  )
}

function Entries({ kind, names, category, save, busy }: { kind: ListKind; names: string[]; category?: string; save: Save; busy: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {names.map((name) => (
        <span key={name} className="inline-flex items-center rounded-lg bg-zinc-100 py-1 pl-2.5 pr-1 text-sm text-zinc-800">
          <EditableName kind={kind} name={name} category={category} save={save} busy={busy} locked={kind === 'product_type' && BUILT_IN_PRODUCT_TYPES.includes(name)} />
        </span>
      ))}
      <AddEntry kind={kind} category={category} save={save} busy={busy} />
    </div>
  )
}

function EditableName({ kind, name, category, save, busy, strong, locked }: {
  kind: ListKind
  name: string
  category?: string
  save: Save
  busy: boolean
  strong?: boolean
  locked?: boolean
}) {
  const [value, setValue] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  if (value !== null) {
    return (
      <form
        className="inline-flex items-center gap-1"
        onSubmit={async (event) => {
          event.preventDefault()
          if (value.trim() === name || await save({ action: 'rename', kind, name, newName: value, category }, `Renamed to ${value.trim()}`)) setValue(null)
        }}
      >
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} aria-label={`New name for ${name}`} className={cn(inputCls, 'w-44 py-1')} />
        <button type="submit" disabled={busy || !value.trim()} className="rounded p-1.5 text-emerald-700 hover:bg-emerald-50" aria-label="Save"><Check className="h-4 w-4" /></button>
        <button type="button" onClick={() => setValue(null)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-200" aria-label="Cancel"><X className="h-4 w-4" /></button>
      </form>
    )
  }
  return (
    <span className="inline-flex items-center gap-0.5">
      <span className={cn('mr-1', strong && 'text-sm font-semibold text-zinc-900')}>{name}</span>
      {!locked && (
        <>
          <button type="button" disabled={busy} onClick={() => setValue(name)} className="rounded p-1.5 text-zinc-400 hover:bg-white hover:text-zinc-700" aria-label={`Rename ${name}`}><Pencil className="h-3.5 w-3.5" /></button>
          <button type="button" disabled={busy} onClick={() => setConfirm(true)} className="rounded p-1.5 text-zinc-400 hover:bg-white hover:text-red-600" aria-label={`Remove ${name}`}><Trash2 className="h-3.5 w-3.5" /></button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title={`Remove “${name}”?`}
            description={`It will no longer be offered as a ${LIST_LABELS[kind]}${kind === 'category' ? ', and its subcategories go with it' : ''}. Records that already use it keep it.`}
            confirmLabel="Remove"
            variant="destructive"
            loading={busy}
            onConfirm={async () => { if (await save({ action: 'remove', kind, name, category }, `${name} removed`)) setConfirm(false) }}
          />
        </>
      )}
    </span>
  )
}

function AddEntry({ kind, category, save, busy, className }: { kind: ListKind; category?: string; save: Save; busy: boolean; className?: string }) {
  const [value, setValue] = useState<string | null>(null)
  if (value === null) {
    return (
      <button type="button" onClick={() => setValue('')} className={cn(quietBtn, 'border-dashed px-2.5 py-1', className)}>
        <Plus className="h-3.5 w-3.5" /> Add {LIST_LABELS[kind]}
      </button>
    )
  }
  return (
    <form
      className={cn('flex items-center gap-2', className)}
      onSubmit={async (event) => {
        event.preventDefault()
        if (await save({ action: 'add', kind, name: value, category }, `${value.trim()} added`)) setValue(null)
      }}
    >
      <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} placeholder={`New ${LIST_LABELS[kind]}`} aria-label={`New ${LIST_LABELS[kind]}`} className={cn(inputCls, 'w-44 py-1')} />
      <button type="submit" disabled={busy || !value.trim()} className={cn(primaryBtn, 'px-3 py-1.5')}>Add</button>
      <button type="button" onClick={() => setValue(null)} className="text-sm text-zinc-500">Cancel</button>
    </form>
  )
}

function GstField({ category, gst, save, busy }: { category: string; gst: number; save: Save; busy: boolean }) {
  const [value, setValue] = useState(String(gst))
  const changed = value.trim() !== '' && Number(value) !== gst
  return (
    <form
      className="flex items-center gap-1.5 text-sm text-zinc-600"
      onSubmit={(event) => {
        event.preventDefault()
        if (changed) void save({ action: 'set_gst', kind: 'category', name: category, gst: Number(value) }, `${category}: new products start with ${value}% GST`)
      }}
    >
      <label htmlFor={`gst-${category}`}>GST</label>
      <input id={`gst-${category}`} type="number" min="0" max="100" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} className={cn(inputCls, 'w-20 py-1')} />
      %
      {changed && <button type="submit" disabled={busy} className={cn(primaryBtn, 'px-3 py-1.5')}>Save</button>}
    </form>
  )
}
