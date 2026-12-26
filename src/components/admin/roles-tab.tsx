'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { deleteRole, getRoles, saveRole, type RoleInput } from '@/lib/actions/setup'
import { TABS, type AppRole } from '@/lib/access'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { inputCls, labelCls, primaryBtn, quietBtn } from '@/components/orders/order-bits'
import { cn } from '@/lib/utils'

type RoleRow = AppRole & { people: number }

interface RoleForm {
  id: string | null
  builtIn: boolean
  name: string
  base_role: 'manager' | 'salesperson'
  tabs: string[]
  max: string
  above: string
  orders_scope: 'all' | 'own'
  orders_create: boolean
  orders_customer: boolean
}

const toForm = (role?: RoleRow): RoleForm => ({
  id: role?.id ?? null,
  builtIn: !!role?.key,
  name: role?.name ?? '',
  base_role: role?.base_role ?? 'salesperson',
  tabs: role?.tabs ?? ['hr'],
  max: String(role?.max_discount_pct ?? 0),
  above: String(role?.approval_above_pct ?? 0),
  orders_scope: role?.orders_scope ?? 'own',
  orders_create: role?.orders_create ?? false,
  orders_customer: role?.orders_customer ?? false,
})

/** Admin → Roles: who sees which tabs. */
export function RolesTab() {
  const router = useRouter()
  const [roles, setRoles] = useState<RoleRow[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [form, setForm] = useState<RoleForm | null>(null)
  const [removing, setRemoving] = useState<RoleRow | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    const { data, error } = await getRoles()
    setRoles(data)
    setProblem(error)
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches; the state is set when the answer arrives
    void load()
  }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!form) return
    setBusy(true)
    const input: RoleInput = {
      id: form.id, name: form.name, base_role: form.base_role, tabs: form.tabs,
      max_discount_pct: Number(form.max || 0), approval_above_pct: Number(form.above || 0),
      orders_scope: form.orders_scope, orders_create: form.orders_create, orders_customer: form.orders_customer,
    }
    const { error } = await saveRole(input)
    setBusy(false)
    if (error) { toast.error(error); return }
    toast.success(form.id ? 'Role saved' : `${form.name.trim()} added. Now give it to people under Team.`)
    setForm(null)
    await load()
    router.refresh()
  }

  if (!roles) return <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
  if (problem) return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{problem}</p>

  if (form) {
    const set = (patch: Partial<RoleForm>) => setForm({ ...form, ...patch })
    const has = (tab: string) => form.tabs.includes(tab)
    return (
      <form onSubmit={submit} className="max-w-3xl space-y-6 rounded-xl border border-zinc-200 bg-white p-4 sm:p-6">
        <div>
          <label htmlFor="role-name" className={labelCls}>Role name</label>
          <input id="role-name" value={form.name} disabled={form.builtIn} maxLength={40} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Office Guard" className={cn(inputCls, 'sm:max-w-sm')} />
        </div>

        <fieldset>
          <legend className={labelCls}>What can this role see?</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {TABS.map((tab) => (
              <Tick key={tab.key} label={tab.label} hint={tab.hint} checked={has(tab.key)} onChange={(on) => set({ tabs: on ? [...form.tabs, tab.key] : form.tabs.filter((key) => key !== tab.key) })} />
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500">The Admin tab is only for people with the Admin role.</p>
        </fieldset>

        {has('orders') && (
          <fieldset>
            <legend className={labelCls}>On orders, this role can</legend>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Tick label="See every order" hint="Otherwise only orders they took or were given" checked={form.orders_scope === 'all'} onChange={(on) => set({ orders_scope: on ? 'all' : 'own' })} />
              <Tick label="Take and edit orders" hint="For the showroom. The factory does not need this." checked={form.orders_create} onChange={(on) => set({ orders_create: on })} />
              <Tick label="See the customer’s mobile and address" hint="The name is always shown" checked={form.orders_customer} onChange={(on) => set({ orders_customer: on })} />
            </div>
            <p className="mt-2 text-xs text-zinc-500">Prices and payments on orders are shown to admins only.</p>
          </fieldset>
        )}

        {form.builtIn ? (
          <p className="text-sm text-zinc-500">The discount limits of this role are under Discount Rules.</p>
        ) : (
          <>
            <fieldset>
              <legend className={labelCls}>Whose leads, quotations and invoices do they see?</legend>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Tick type="radio" label="Their own" hint="Like a salesperson" checked={form.base_role === 'salesperson'} onChange={() => set({ base_role: 'salesperson' })} />
                <Tick type="radio" label="Their own and their team’s" hint="Like a manager. They also approve discounts and see cost prices." checked={form.base_role === 'manager'} onChange={() => set({ base_role: 'manager' })} />
              </div>
            </fieldset>
            <div className="grid grid-cols-1 gap-4 sm:max-w-lg sm:grid-cols-2">
              <div>
                <label htmlFor="role-max" className={labelCls}>Highest discount (%)</label>
                <input id="role-max" type="number" min="0" max="100" step="0.5" value={form.max} onChange={(e) => set({ max: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label htmlFor="role-above" className={labelCls}>Needs approval above (%)</label>
                <input id="role-above" type="number" min="0" max="100" step="0.5" value={form.above} onChange={(e) => set({ above: e.target.value })} className={inputCls} />
              </div>
            </div>
          </>
        )}

        <div className="flex justify-end gap-3 border-t border-zinc-100 pt-4">
          <button type="button" onClick={() => setForm(null)} disabled={busy} className={quietBtn}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryBtn}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save role</button>
        </div>
      </form>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-500">Make a role, tick what it can see, then give it to people under Team.</p>
        <button type="button" onClick={() => setForm(toForm())} className={primaryBtn}><Plus className="h-4 w-4" /> Add role</button>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <article className="rounded-xl border border-zinc-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-zinc-900">Admin</h3>
          <p className="mt-1 text-sm text-zinc-500">Sees and changes everything. This cannot be limited.</p>
        </article>
        {roles.map((role) => (
          <article key={role.id} className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">{role.name}</h3>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-500"><Users className="h-3 w-3" /> {role.people} {role.people === 1 ? 'person' : 'people'}</p>
              </div>
              <div className="flex">
                <button type="button" onClick={() => setForm(toForm(role))} className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100" aria-label={`Edit ${role.name}`}><Pencil className="h-4 w-4" /></button>
                {!role.key && <button type="button" onClick={() => setRemoving(role)} className="rounded-lg p-2 text-zinc-500 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${role.name}`}><Trash2 className="h-4 w-4" /></button>}
              </div>
            </div>
            <p className="mt-2 flex flex-wrap gap-1.5">
              {TABS.filter((tab) => role.tabs.includes(tab.key)).map((tab) => <span key={tab.key} className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">{tab.label}</span>)}
            </p>
          </article>
        ))}
      </div>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null) }}
        title={`Delete the role “${removing?.name}”?`}
        description="A role that people still have cannot be deleted."
        confirmLabel="Delete"
        variant="destructive"
        loading={busy}
        onConfirm={async () => {
          if (!removing) return
          setBusy(true)
          const { error } = await deleteRole(removing.id)
          setBusy(false)
          setRemoving(null)
          if (error) { toast.error(error); return }
          toast.success('Role deleted')
          await load()
        }}
      />
    </div>
  )
}

export function Tick({ label, hint, checked, onChange, type = 'checkbox' }: {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  type?: 'checkbox' | 'radio'
}) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3', checked ? 'border-blue-300 bg-blue-50/60' : 'border-zinc-200 hover:bg-zinc-50')}>
      <input type={type} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 flex-none accent-blue-700" />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-zinc-900">{label}</span>
        {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      </span>
    </label>
  )
}
