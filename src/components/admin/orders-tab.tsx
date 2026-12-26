'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { getOrderSetup, getRoles, removeDepartment, saveDepartment, saveOrderSettings, type Department } from '@/lib/actions/setup'
import { CANCELLED_STAGE, DONE_STAGE, FIRST_STAGE, ORDER_EVENTS, type OrderSettings } from '@/lib/orders'
import { Tick } from '@/components/admin/roles-tab'
import { inputCls, labelCls, primaryBtn, quietBtn } from '@/components/orders/order-bits'
import { cn } from '@/lib/utils'

interface StageDraft {
  key: string
  /** The name it has on saved orders; null for a new one. */
  was: string | null
  name: string
}

/** Admin → Orders: departments, stages, and who is reminded when. */
export function OrdersTab() {
  const [problem, setProblem] = useState<string | null>(null)
  const [settings, setSettings] = useState<OrderSettings | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [stages, setStages] = useState<StageDraft[]>([])
  const [roles, setRoles] = useState<{ id: string; name: string }[]>([])
  const [newDepartment, setNewDepartment] = useState('')
  const [startNumber, setStartNumber] = useState('')
  const [days, setDays] = useState({ factory: '', customer: '' })
  const [busy, setBusy] = useState(false)

  async function load() {
    const [setup, roleList] = await Promise.all([getOrderSetup(), getRoles()])
    setProblem(setup.error)
    setDepartments(setup.departments)
    setRoles(roleList.data.map(({ id, name }) => ({ id, name })))
    if (setup.settings) {
      setSettings(setup.settings)
      setStages(setup.settings.middleStages.map((name) => ({ key: name, was: name, name })))
      setStartNumber(String(setup.settings.startNumber))
      setDays({ factory: String(setup.settings.alerts.factoryDays), customer: String(setup.settings.alerts.customerDays) })
    }
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches; the state is set when the answer arrives
    void load()
  }, [])

  if (problem) return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{problem}</p>
  if (!settings) return <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />

  const alerts = settings.alerts
  const setAlerts = (patch: Partial<OrderSettings['alerts']>) => setSettings({ ...settings, alerts: { ...alerts, ...patch } })

  async function department(work: Promise<{ error: string | null }>, done: string) {
    setBusy(true)
    const { error } = await work
    if (error) toast.error(error)
    else {
      toast.success(done)
      const setup = await getOrderSetup()
      setDepartments(setup.departments)
    }
    setBusy(false)
    return !error
  }

  async function save() {
    if (!settings) return
    for (const value of [days.factory, days.customer]) {
      if (!/^\d{1,2}$/.test(value.trim()) || Number(value) > 60) { toast.error('The number of days must be between 0 and 60'); return }
    }
    if (!/^\d{1,7}$/.test(startNumber.trim()) || Number(startNumber) < 1) { toast.error('The first order number must be 1 or more'); return }
    setBusy(true)
    const { error } = await saveOrderSettings(
      {
        middleStages: stages.map((stage) => stage.name.trim()),
        startNumber: Number(startNumber),
        alerts: { ...alerts, factoryDays: Number(days.factory), customerDays: Number(days.customer) },
      },
      stages.flatMap((stage) => (stage.was && stage.was !== stage.name.trim() ? [{ from: stage.was, to: stage.name.trim() }] : [])),
    )
    setBusy(false)
    if (error) { toast.error(error); return }
    toast.success('Order settings saved')
    await load()
  }

  const move = (index: number, by: number) => {
    const next = [...stages]
    const [stage] = next.splice(index, 1)
    next.splice(index + by, 0, stage)
    setStages(next)
  }

  const card = 'rounded-xl border border-zinc-200 bg-white p-4 sm:p-5'
  const heading = 'text-sm font-semibold text-zinc-900'

  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className={heading}>Departments</h2>
        <p className="mb-3 text-xs text-zinc-500">Where an order can be sent. A change here is saved at once.</p>
        <ul className="max-w-md space-y-2">
          {departments.filter((d) => d.is_active).map((d) => (
            <li key={d.id} className="flex items-center gap-2">
              <input
                defaultValue={d.name}
                aria-label={`Name of ${d.name}`}
                maxLength={60}
                disabled={busy}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                onBlur={async (e) => {
                  const input = e.currentTarget
                  const name = input.value.trim()
                  if (name !== d.name && !(name && await department(saveDepartment({ id: d.id, name }), `Renamed to ${name}`))) input.value = d.name
                }}
                className={inputCls}
              />
              <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Remove ${d.name}? Orders already sent there keep it.`)) void department(removeDepartment(d.id), `${d.name} removed`) }} className="rounded-lg p-2 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${d.name}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-3 flex max-w-md gap-2"
          onSubmit={async (event) => {
            event.preventDefault()
            if (newDepartment.trim() && await department(saveDepartment({ name: newDepartment }), `${newDepartment.trim()} added`)) setNewDepartment('')
          }}
        >
          <input value={newDepartment} maxLength={60} onChange={(e) => setNewDepartment(e.target.value)} placeholder="New department" aria-label="New department" className={inputCls} />
          <button type="submit" disabled={busy || !newDepartment.trim()} className={primaryBtn}><Plus className="h-4 w-4" /> Add</button>
        </form>
      </section>

      <section className={card}>
        <h2 className={heading}>Order stages</h2>
        <p className="mb-3 text-xs text-zinc-500">The steps an order goes through. The first step and the two endings are fixed.</p>
        <ol className="max-w-md space-y-2">
          <li className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-500">{FIRST_STAGE}</li>
          {stages.map((stage, index) => (
            <li key={stage.key} className="flex items-center gap-1">
              <input value={stage.name} maxLength={40} aria-label={`Stage ${index + 2}`} onChange={(e) => setStages(stages.map((s) => (s.key === stage.key ? { ...s, name: e.target.value } : s)))} className={inputCls} />
              <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className="rounded p-2 text-zinc-400 hover:bg-zinc-100 disabled:opacity-30" aria-label={`Move ${stage.name} up`}><ArrowUp className="h-4 w-4" /></button>
              <button type="button" disabled={index === stages.length - 1} onClick={() => move(index, 1)} className="rounded p-2 text-zinc-400 hover:bg-zinc-100 disabled:opacity-30" aria-label={`Move ${stage.name} down`}><ArrowDown className="h-4 w-4" /></button>
              <button type="button" onClick={() => setStages(stages.filter((s) => s.key !== stage.key))} className="rounded p-2 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${stage.name}`}><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
          <li><button type="button" onClick={() => setStages([...stages, { key: `new-${Date.now()}`, was: null, name: '' }])} className={cn(quietBtn, 'border-dashed')}><Plus className="h-4 w-4" /> Add stage</button></li>
          <li className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-500">{DONE_STAGE}</li>
          <li className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-500">{CANCELLED_STAGE}</li>
        </ol>
        <div className="mt-4 max-w-md">
          <label htmlFor="start-number" className={labelCls}>First order number</label>
          <input id="start-number" type="number" min="1" value={startNumber} onChange={(e) => setStartNumber(e.target.value)} className={cn(inputCls, 'w-36')} />
          <p className="mt-1 text-xs text-zinc-500">To carry on from the paper book, enter its next number. After that each order gets the next one.</p>
        </div>
      </section>

      <section className={card}>
        <h2 className={heading}>Order notifications</h2>
        <div className="mt-4 grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="customer-days" className={labelCls}>Remind before customer delivery (days)</label>
            <input id="customer-days" type="number" min="0" max="60" value={days.customer} onChange={(e) => setDays({ ...days, customer: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label htmlFor="factory-days" className={labelCls}>Remind before factory delivery (days)</label>
            <input id="factory-days" type="number" min="0" max="60" value={days.factory} onChange={(e) => setDays({ ...days, factory: e.target.value })} className={inputCls} />
          </div>
        </div>
        <p className="mt-1 text-xs text-zinc-500">Late orders are always shown, until they are delivered.</p>

        <Group title="Who is told?">
          <Tick label="Admins" checked={alerts.notifyAdmins} onChange={(on) => setAlerts({ notifyAdmins: on })} />
          <Tick label="The person who took the order" checked={alerts.notifyTakenBy} onChange={(on) => setAlerts({ notifyTakenBy: on })} />
          <Tick label="The person the order was given to" checked={alerts.notifyAssigned} onChange={(on) => setAlerts({ notifyAssigned: on })} />
          {roles.map((role) => (
            <Tick key={role.id} label={`Everyone with the role ${role.name}`} hint="Only for orders they can see" checked={alerts.notifyRoles.includes(role.id)} onChange={(on) => setAlerts({ notifyRoles: on ? [...alerts.notifyRoles, role.id] : alerts.notifyRoles.filter((id) => id !== role.id) })} />
          ))}
        </Group>
        <Group title="Tell them when">
          {ORDER_EVENTS.map((event) => (
            <Tick key={event.key} label={event.label} checked={alerts.events.includes(event.key)} onChange={(on) => setAlerts({ events: on ? [...alerts.events, event.key] : alerts.events.filter((key) => key !== event.key) })} />
          ))}
        </Group>
        <Group title="Where does it show?">
          <Tick label="Pop-up after signing in" checked={alerts.popupOnLogin} onChange={(on) => setAlerts({ popupOnLogin: on })} />
          <Tick label="Pop-up when Orders is opened" checked={alerts.popupOnOrders} onChange={(on) => setAlerts({ popupOnOrders: on })} />
          <Tick label="On the dashboard" checked={alerts.showOnDashboard} onChange={(on) => setAlerts({ showOnDashboard: on })} />
        </Group>
      </section>

      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={busy} className={primaryBtn}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save stages and notifications</button>
      </div>
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-5">
      <legend className={labelCls}>{title}</legend>
      <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}
