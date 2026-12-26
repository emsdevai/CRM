'use server'

// Order management. The order tables have no row security for signed-in users:
// everything goes through here with the service key, so EVERY function must start
// with viewer() and check canSeeOrder / canEditOrder / canSeeMoney.

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { accessFor, canOpen, type AppRole } from '@/lib/access'
import {
  allStages, canEditOrder, canSeeMoney, canSeeOrder, isClosed, isTold, itemsTotal, orderBalance, orderProblem,
  orderFigures, orderRecipients, orderReminders, CANCELLED_STAGE, DONE_STAGE, DUE_SOON_DAYS, FIRST_STAGE,
  type OrderEvent, type OrderInput, type OrderFigures, type OrderPeople, type OrderReminder, type StatOrder, type OrderViewer, type OrderPaymentStatus,
} from '@/lib/orders'
import { getCurrentAccess, NO_TAB_ACCESS } from '@/lib/server/access'
import { getTeamMemberIds, isMissingRelationError } from '@/lib/server/context'
import { createServiceClient } from '@/lib/server/service-client'
import { getOrderSettings } from '@/lib/server/setup'
import { addDays, formatDaySlash, isDay, istDayStart, startOfMonth, todayIST } from '@/lib/utils/dates'
import type { Role } from '@/lib/types/database'

const SETUP = 'Orders are not ready yet: database file 0026 has to be run in Supabase first.'
const NOT_FOUND = 'This order was not found, or your role cannot see it'
const PHOTO_BUCKET = 'order-photos'
const PHOTO_PATH = /^orders\/[a-z0-9-]{10,60}\.(webp|jpg|png)$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PHOTOS = 10

type Db = ReturnType<typeof createServiceClient>
type Row = Record<string, any>

class Refused extends Error {}
const message = (err: unknown): string => {
  if (err instanceof Refused) return err.message
  console.error('[orders]', err)
  return 'Something went wrong. Please try again.'
}
const check = (error: { code?: string; message: string } | null): void => {
  if (error) throw new Refused(isMissingRelationError(error) ? SETUP : error.message)
}
const clean = (value: string | null | undefined, max: number): string | null => value?.trim().slice(0, max) || null

interface Viewer extends OrderViewer {
  name: string | null
  roleId: string | null
  db: Db
}

async function viewer(): Promise<Viewer> {
  const current = await getCurrentAccess()
  if (!current) throw new Refused('Unauthorized')
  if (!canOpen(current.access, 'orders')) throw new Refused(NO_TAB_ACCESS)
  return {
    id: current.user.id,
    name: current.profile.name,
    access: current.access,
    roleId: current.appRole?.id ?? null,
    teamIds: current.access.role === 'manager' ? await getTeamMemberIds(current.user.id) : [],
    db: createServiceClient(),
  }
}

async function readOrder(v: Viewer, id: string): Promise<Row & OrderPeople> {
  if (!UUID.test(id)) throw new Refused(NOT_FOUND)
  const { data, error } = await v.db.from('orders').select('*').eq('id', id).maybeSingle()
  check(error)
  if (!data || !canSeeOrder(v, data as Row & OrderPeople)) throw new Refused(NOT_FOUND)
  return data as Row & OrderPeople
}

// ---------------------------------------------------------------------------
// People and options
// ---------------------------------------------------------------------------

export interface OrderPerson {
  id: string
  name: string
  roleName: string
}

interface StaffMember extends OrderPerson {
  role: Role
  role_id: string | null
  viewer: OrderViewer
  opensOrders: boolean
}

async function readStaff(db: Db): Promise<StaffMember[]> {
  const [{ data: people, error }, { data: roles }] = await Promise.all([
    db.from('profiles').select('*').order('name'),
    db.from('app_roles').select('*'),
  ])
  check(error)
  const all = (people ?? []) as { id: string; name: string | null; role: Role; manager_id: string | null; custom_role_id?: string | null }[]
  return all.map((person) => {
    const role = ((roles ?? []) as AppRole[]).find((r) => (person.custom_role_id ? r.id === person.custom_role_id : r.key === person.role)) ?? null
    const access = accessFor(person, role)
    return {
      id: person.id,
      name: person.name ?? 'No name',
      roleName: access.roleName,
      role: person.role,
      role_id: role?.id ?? null,
      opensOrders: canOpen(access, 'orders'),
      viewer: { id: person.id, access, teamIds: person.role === 'manager' ? all.filter((p) => p.manager_id === person.id).map((p) => p.id) : [] },
    }
  })
}

export interface OrderOptions {
  people: OrderPerson[]
  departments: { id: string; name: string }[]
  stages: string[]
  nextNumber: number
}

export async function getOrderOptions(): Promise<{ data: OrderOptions | null; error: string | null }> {
  try {
    const v = await viewer()
    const [staff, departments, settings, nextNumber] = await Promise.all([
      readStaff(v.db),
      v.db.from('order_departments').select('id, name').eq('is_active', true).order('sort_order').order('name'),
      getOrderSettings(),
      readNextNumber(v.db),
    ])
    check(departments.error)
    return {
      data: {
        people: staff.map(({ id, name, roleName }) => ({ id, name, roleName })),
        departments: (departments.data ?? []) as { id: string; name: string }[],
        stages: allStages(settings),
        nextNumber,
      },
      error: null,
    }
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

async function readNextNumber(db: Db): Promise<number> {
  const [{ data, error }, settings] = await Promise.all([
    db.from('orders').select('order_no').order('order_no', { ascending: false }).limit(1).maybeSingle(),
    getOrderSettings(),
  ])
  check(error)
  return Math.max(settings.startNumber, (data?.order_no ?? 0) + 1)
}

export interface OrderCustomer {
  id: string
  name: string
  customer_number: string | null
  phone: string | null
  address: string | null
  city: string | null
  state: string | null
}

/** Customers for the order form. Only for people who take orders. */
export async function searchOrderCustomers(query: string): Promise<OrderCustomer[]> {
  try {
    const v = await viewer()
    if (!v.access.ordersCreate) return []
    let q = v.db.from('customers').select('id, name, customer_number, phone, address, city, state').order('name').limit(15)
    const pattern = `%${query.trim().slice(0, 80).replace(/[,()%*\\"]/g, '_')}%`
    if (query.trim()) q = q.or(`name.ilike.${pattern},phone.ilike.${pattern},customer_number.ilike.${pattern}`)
    const { data } = await q
    return (data ?? []) as OrderCustomer[]
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export interface OrderListRow {
  id: string
  order_no: number
  order_date: string
  customer_delivery_date: string | null
  factory_delivery_date: string | null
  customer_name: string
  customer_phone: string | null
  stage: string
  department: string | null
  taken_by: string | null
  assigned_to: string | null
  items: string
  /** Admins only. */
  money: { total: number; paid: number; due: number; status: OrderPaymentStatus } | null
}

const PAGE = 50
const OPEN_LIMIT = 500

export type OrderShow = 'open' | 'late' | 'week'

export async function getOrders(filters: {
  stage?: string
  department?: string
  search?: string
  page?: number
  /** Every open order, without pages. */
  openOnly?: boolean
  /** Open orders, or only the late ones or those due within 7 days. */
  show?: OrderShow
  /** Only this customer's orders. */
  customerId?: string
} = {}): Promise<{ data: OrderListRow[]; count: number; pageSize: number; stageCounts: Record<string, number>; error: string | null }> {
  const empty = { data: [], count: 0, pageSize: PAGE, stageCounts: {} }
  try {
    const v = await viewer()
    const mine = [v.id, ...(v.teamIds ?? [])].join(',')
    // The same rule as canSeeOrder, as a filter.
    // (the query builder's own type is too deep for the compiler to follow here)
    type Query = any
    const scoped = (query: Query): Query =>
      v.access.role === 'admin' || v.access.ordersScope === 'all'
        ? query
        : query.or(`taken_by.in.(${mine}),assigned_to.in.(${mine}),created_by.in.(${mine})`)
    const filtered = (query: Query): Query => {
      let q = scoped(query)
      if (filters.department && UUID.test(filters.department)) q = q.eq('department_id', filters.department)
      if (filters.customerId && UUID.test(filters.customerId)) q = q.eq('customer_id', filters.customerId)
      if (filters.show) {
        // The same rule as dueState, as a filter.
        const today = todayIST()
        const soon = addDays(today, DUE_SOON_DAYS)
        q = q.not('stage', 'in', `("${CANCELLED_STAGE}","${DONE_STAGE}")`)
        if (filters.show === 'late') q = q.or(`factory_delivery_date.lt.${today},customer_delivery_date.lt.${today}`)
        if (filters.show === 'week') {
          q = q
            .or(`factory_delivery_date.lte.${soon},customer_delivery_date.lte.${soon}`)
            .or(`factory_delivery_date.is.null,factory_delivery_date.gte.${today}`)
            .or(`customer_delivery_date.is.null,customer_delivery_date.gte.${today}`)
        }
      }
      const search = filters.search?.trim().slice(0, 80)
      if (search) {
        const pattern = `%${search.replace(/[,()%*\\"]/g, '_')}%`
        const parts = [`customer_name.ilike.${pattern}`]
        if (v.access.ordersCustomer) parts.push(`customer_phone.ilike.${pattern}`)
        const number = Number(search.replace(/^#/, ''))
        if (Number.isInteger(number) && number > 0 && number < 2_000_000_000) parts.push(`order_no.eq.${number}`)
        q = q.or(parts.join(','))
      }
      return q
    }

    const settings = await getOrderSettings()
    const stages = allStages(settings)
    const page = Math.max(1, Math.floor(filters.page ?? 1))
    let list = filtered(v.db.from('orders').select('*, department:order_departments(name)', { count: 'exact' }))
    if (filters.stage && stages.includes(filters.stage)) list = list.eq('stage', filters.stage)
    if (filters.openOnly) list = list.not('stage', 'in', `("${CANCELLED_STAGE}","${DONE_STAGE}")`)
    const ordered = list.order('order_no', { ascending: false })

    const [result, ...counts] = await Promise.all([
      filters.openOnly ? ordered.limit(OPEN_LIMIT) : ordered.range((page - 1) * PAGE, page * PAGE - 1),
      ...stages.map((stage) => filtered(v.db.from('orders').select('id', { count: 'exact', head: true })).eq('stage', stage)),
    ])
    // Asking for a page past the end is an empty page, not a failure.
    if (result.error?.code === 'PGRST103') return { ...empty, error: null }
    check(result.error)
    const rows = (result.data ?? []) as Row[]
    const ids = rows.map((row) => row.id as string)

    const [items, staff, money] = await Promise.all([
      readIn(v.db, 'order_items', 'order_id, name, qty, sort_order', ids),
      readStaff(v.db),
      canSeeMoney(v) ? readMoney(v.db, ids) : Promise.resolve(null),
    ])
    const nameOf = (id: string | null) => staff.find((person) => person.id === id)?.name ?? null

    return {
      data: rows.map((row) => ({
        id: row.id,
        order_no: row.order_no,
        order_date: row.order_date,
        customer_delivery_date: row.customer_delivery_date,
        factory_delivery_date: row.factory_delivery_date,
        customer_name: row.customer_name,
        customer_phone: v.access.ordersCustomer ? row.customer_phone : null,
        stage: row.stage,
        department: row.department?.name ?? null,
        taken_by: nameOf(row.taken_by),
        assigned_to: nameOf(row.assigned_to),
        items: items
          .filter((item) => item.order_id === row.id)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((item) => (item.qty > 1 ? `${item.qty} × ${item.name}` : item.name))
          .join(', '),
        money: money?.get(row.id) ?? (money ? { total: 0, ...orderBalance(0, []) } : null),
      })),
      count: result.count ?? 0,
      pageSize: PAGE,
      stageCounts: Object.fromEntries(stages.map((stage, index) => [stage, counts[index].count ?? 0])),
      error: null,
    }
  } catch (err) {
    return { ...empty, error: message(err) }
  }
}

/** Every row for these orders, in pages: one request returns 1,000 rows at most. */
async function readIn(db: Db, table: string, columns: string, orderIds: string[]): Promise<Row[]> {
  const rows: Row[] = []
  for (let start = 0; start < orderIds.length; start += 100) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from(table).select(columns).in('order_id', orderIds.slice(start, start + 100))
        .order(table === 'order_money' ? 'order_id' : 'id').range(from, from + 999)
      check(error)
      rows.push(...((data ?? []) as unknown as Row[]))
      if ((data ?? []).length < 1000) break
    }
  }
  return rows
}

async function readMoney(db: Db, ids: string[]): Promise<Map<string, NonNullable<OrderListRow['money']>>> {
  const [totals, payments] = await Promise.all([
    readIn(db, 'order_money', 'order_id, total', ids),
    readIn(db, 'order_payments', 'order_id, amount', ids),
  ])
  return new Map(ids.map((id) => {
    const total = Number(totals.find((row) => row.order_id === id)?.total ?? 0)
    return [id, { total, ...orderBalance(total, payments.filter((p) => p.order_id === id).map((p) => ({ amount: Number(p.amount) }))) }]
  }))
}

// ---------------------------------------------------------------------------
// The dashboard
// ---------------------------------------------------------------------------

export interface OrderStats extends OrderFigures {
  deliveredThisMonth: number
  /** Admins only. */
  money: { takenThisMonth: number; receivedThisMonth: number; due: number; dueCount: number } | null
}

/** Every row of a query, in pages: one request returns 1,000 rows at most. */
async function readAll(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    check(error)
    const found = (data ?? []) as Row[]
    rows.push(...found)
    if (found.length < 1000) return rows
  }
}

export async function getOrderStats(): Promise<{ data: OrderStats | null; error: string | null }> {
  try {
    const v = await viewer()
    const today = todayIST()
    const monthStart = startOfMonth(today)
    const admin = canSeeMoney(v)
    const [all, departments, settings, delivered, totals, payments] = await Promise.all([
      readAll((from, to) => v.db
        .from('orders')
        .select('id, order_no, order_date, stage, customer_name, factory_delivery_date, customer_delivery_date, department_id, taken_by, assigned_to, created_by')
        .order('id').range(from, to)),
      // Also those the admin has removed: orders sent there keep them.
      v.db.from('order_departments').select('id, name').order('sort_order').order('name'),
      getOrderSettings(),
      readAll((from, to) => v.db
        .from('order_activities').select('order_id')
        .eq('type', 'stage').like('text', `%→ ${DONE_STAGE}`).gte('created_at', istDayStart(monthStart))
        .order('id').range(from, to)),
      admin ? readAll((from, to) => v.db.from('order_money').select('order_id, total').order('order_id').range(from, to)) : null,
      admin ? readAll((from, to) => v.db.from('order_payments').select('order_id, amount, paid_on').order('id').range(from, to)) : null,
    ])
    check(departments.error)
    const orders = (all as (StatOrder & OrderPeople)[]).filter((order) => canSeeOrder(v, order))
    const deliveredIds = new Set(delivered.map((row) => row.order_id as string))

    let money: OrderStats['money'] = null
    if (totals && payments) {
      const totalOf = new Map(totals.map((row) => [row.order_id as string, Number(row.total)]))
      const paidOf = new Map<string, number>()
      for (const row of payments) paidOf.set(row.order_id, (paidOf.get(row.order_id) ?? 0) + Number(row.amount))
      const live = orders.filter((order) => order.stage !== CANCELLED_STAGE)
      const dues = live.map((order) => orderBalance(totalOf.get(order.id) ?? 0, [{ amount: paidOf.get(order.id) ?? 0 }]).due).filter((due) => due > 0)
      money = {
        takenThisMonth: live.filter((order) => order.order_date >= monthStart && order.order_date <= today).reduce((sum, order) => sum + (totalOf.get(order.id) ?? 0), 0),
        receivedThisMonth: payments.filter((row) => row.paid_on >= monthStart && row.paid_on <= today).reduce((sum, row) => sum + Number(row.amount), 0),
        due: dues.reduce((sum, due) => sum + due, 0),
        dueCount: dues.length,
      }
    }
    return {
      data: {
        ...orderFigures(orders, allStages(settings), (departments.data ?? []) as { id: string; name: string }[], today),
        deliveredThisMonth: orders.filter((order) => order.stage === DONE_STAGE && deliveredIds.has(order.id)).length,
        money,
      },
      error: null,
    }
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

// ---------------------------------------------------------------------------
// One order
// ---------------------------------------------------------------------------

export interface OrderDetail {
  id: string
  order_no: number
  order_date: string
  customer_delivery_date: string | null
  factory_delivery_date: string | null
  /** Null for people who may not see the customer's details. */
  customer: { id: string; number: string | null; phone: string | null; address: string | null; city: string | null; state: string | null } | null
  customer_name: string
  department_id: string | null
  department: string | null
  stage: string
  taken_by: string | null
  assigned_to: string | null
  instructions: string | null
  photos: { path: string; url: string }[]
  items: { id: string; name: string; size: string | null; description: string | null; qty: number; rate: number | null }[]
  activities: { id: string; type: string; text: string; by: string | null; created_at: string }[]
  created_at: string
  can: { edit: boolean; assign: boolean; delete: boolean }
  /** Admins only. */
  money: {
    total: number
    paid: number
    due: number
    status: OrderPaymentStatus
    payments: { id: string; amount: number; method: string | null; paid_on: string; note: string | null }[]
  } | null
}

export async function getOrder(id: string): Promise<{ data: OrderDetail | null; error: string | null }> {
  try {
    const v = await viewer()
    const order = await readOrder(v, id)
    const admin = canSeeMoney(v)

    let activityQuery = v.db.from('order_activities').select('id, type, text, by, created_at').eq('order_id', id)
    if (!admin) activityQuery = activityQuery.eq('admin_only', false)

    const [items, activities, staff, department, customer, money, payments, photos] = await Promise.all([
      v.db.from('order_items').select('id, name, size, description, qty').eq('order_id', id).order('sort_order'),
      activityQuery.order('created_at', { ascending: false }).limit(500),
      readStaff(v.db),
      order.department_id ? v.db.from('order_departments').select('name').eq('id', order.department_id).maybeSingle() : null,
      v.access.ordersCustomer ? v.db.from('customers').select('customer_number').eq('id', order.customer_id).maybeSingle() : null,
      admin ? v.db.from('order_money').select('rates, total').eq('order_id', id).maybeSingle() : null,
      admin ? v.db.from('order_payments').select('id, amount, method, paid_on, note').eq('order_id', id).order('paid_on').order('created_at') : null,
      signPhotos(v.db, (order.photos ?? []) as string[]),
    ])
    check(items.error)
    check(activities.error)
    check(money?.error ?? null)
    check(payments?.error ?? null)

    const nameOf = (personId: string | null) => staff.find((person) => person.id === personId)?.name ?? null
    const rates = (money?.data?.rates ?? {}) as Record<string, number>
    const total = Number(money?.data?.total ?? 0)
    const paymentRows = ((payments?.data ?? []) as Row[]).map((p) => ({
      id: p.id as string, amount: Number(p.amount), method: p.method as string | null, paid_on: p.paid_on as string, note: p.note as string | null,
    }))
    const mayEdit = canEditOrder(v, order)

    return {
      data: {
        id: order.id,
        order_no: order.order_no,
        order_date: order.order_date,
        customer_delivery_date: order.customer_delivery_date,
        factory_delivery_date: order.factory_delivery_date,
        customer_name: order.customer_name,
        customer: v.access.ordersCustomer
          ? {
              id: order.customer_id, number: customer?.data?.customer_number ?? null, phone: order.customer_phone,
              address: order.address, city: order.city, state: order.state,
            }
          : null,
        department_id: order.department_id,
        department: department?.data?.name ?? null,
        stage: order.stage,
        taken_by: order.taken_by,
        assigned_to: order.assigned_to,
        instructions: order.instructions,
        photos,
        items: ((items.data ?? []) as Row[]).map((item) => ({
          id: item.id, name: item.name, size: item.size, description: item.description, qty: item.qty,
          rate: admin && rates[item.id] !== undefined ? Number(rates[item.id]) : null,
        })),
        activities: ((activities.data ?? []) as Row[]).map((a) => ({
          id: a.id, type: a.type, text: a.text, created_at: a.created_at, by: nameOf(a.by),
        })),
        created_at: order.created_at,
        can: { edit: mayEdit, assign: mayEdit, delete: v.access.role === 'admin' },
        money: admin ? { total, ...orderBalance(total, paymentRows), payments: paymentRows } : null,
      },
      error: null,
    }
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

/** Links to the private photos, good for twelve hours. */
async function signPhotos(db: Db, paths: string[]): Promise<{ path: string; url: string }[]> {
  if (paths.length === 0) return []
  const { data } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 12 * 60 * 60)
  return (data ?? []).flatMap((entry) => (entry.signedUrl && entry.path ? [{ path: entry.path, url: entry.signedUrl }] : []))
}

export async function uploadOrderPhoto(formData: FormData): Promise<{ photo: { path: string; url: string } | null; error: string | null }> {
  try {
    const v = await viewer()
    if (!v.access.ordersCreate) return { photo: null, error: NO_TAB_ACCESS }
    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) return { photo: null, error: 'No photo received' }
    if (file.size > 4 * 1024 * 1024) return { photo: null, error: 'Photo is too large (4 MB at most)' }
    const bytes = new Uint8Array(await file.arrayBuffer())
    // Judged by the first bytes, not by the name.
    const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
    const type =
      ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' ? { ext: 'webp', mime: 'image/webp' }
        : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? { ext: 'jpg', mime: 'image/jpeg' }
          : bytes[0] === 0x89 && ascii(1, 4) === 'PNG' ? { ext: 'png', mime: 'image/png' } : null
    if (!type) return { photo: null, error: 'Only JPG, PNG or WebP photos can be used' }

    const path = `orders/${randomUUID()}.${type.ext}`
    const { error } = await v.db.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false })
    if (error) return { photo: null, error: /bucket/i.test(error.message) ? SETUP : `Photo upload failed: ${error.message}` }
    const [photo] = await signPhotos(v.db, [path])
    return { photo: photo ?? null, error: photo ? null : 'Photo upload failed. Please try again.' }
  } catch (err) {
    return { photo: null, error: message(err) }
  }
}

// ---------------------------------------------------------------------------
// Create and edit
// ---------------------------------------------------------------------------

/** Checks the choices against the database, so an order can never point at something that is not there. */
async function readChoices(v: Viewer, input: OrderInput, before: Row | null) {
  const staff = await readStaff(v.db)
  const person = (id: string | null | undefined, label: string) => {
    if (!id) return null
    if (!staff.some((p) => p.id === id)) throw new Refused(`Choose who ${label}`)
    return id
  }
  let departmentId: string | null = null
  if (input.department_id) {
    const { data } = await v.db.from('order_departments').select('id, is_active').eq('id', input.department_id).maybeSingle()
    if (!data || (!data.is_active && before?.department_id !== data.id)) throw new Refused('Choose a department from the list')
    departmentId = data.id
  }
  const kept = (before?.photos ?? []) as string[]
  const photos = [...new Set(input.photos ?? kept)].filter((path) => PHOTO_PATH.test(path))
  if (photos.length > MAX_PHOTOS) throw new Refused(`An order can have ${MAX_PHOTOS} photos at most`)
  return {
    staff,
    values: {
      order_date: input.order_date,
      customer_delivery_date: input.customer_delivery_date || null,
      factory_delivery_date: input.factory_delivery_date || null,
      department_id: departmentId,
      taken_by: person(input.taken_by, 'took the order'),
      assigned_to: person(input.assigned_to, 'the order is for'),
      instructions: clean(input.instructions, 3000),
      photos,
    },
  }
}

const customerColumns = (input: OrderInput) => ({
  customer_name: input.customer_name.replace(/\s+/g, ' ').trim().slice(0, 200),
  customer_phone: clean(input.customer_phone, 30),
  address: clean(input.address, 500),
  city: clean(input.city, 100),
  state: clean(input.state, 100),
})

/** The customer the order is for; a new one is added to Customers. */
async function findOrAddCustomer(v: Viewer, input: OrderInput): Promise<{ id: string; added: boolean }> {
  if (input.customer_id) {
    const { data } = await v.db.from('customers').select('id').eq('id', input.customer_id).maybeSingle()
    if (!data) throw new Refused('This customer was not found. Choose the customer again.')
    return { id: data.id, added: false }
  }
  const details = customerColumns(input)
  const digits = (details.customer_phone ?? '').replace(/\D/g, '').slice(-10)
  const { data: same } = await v.db.from('customers').select('id, name').ilike('phone', `%${digits}%`).limit(5)
  if (same && same.length > 0) {
    const match = same.find((c) => (c.name ?? '').trim().toLowerCase() === details.customer_name.toLowerCase())
    if (match) return { id: match.id, added: false }
    throw new Refused(`${same[0].name} is already a customer with this mobile number. Search and choose them, or check the number.`)
  }
  const { data: added, error } = await v.db
    .from('customers')
    .insert({
      name: details.customer_name, phone: details.customer_phone, address: details.address, city: details.city, state: details.state,
      salesperson_id: input.taken_by || v.id,
    })
    .select('id')
    .single()
  check(error)
  return { id: added!.id, added: true }
}

/** Writes the lines and, from them, the money. Rates of kept lines stay unless an admin changes them. */
async function writeItems(v: Viewer, orderId: string, input: OrderInput): Promise<void> {
  const [{ data: old, error }, { data: money, error: moneyError }] = await Promise.all([
    v.db.from('order_items').select('id').eq('order_id', orderId),
    v.db.from('order_money').select('rates').eq('order_id', orderId).maybeSingle(),
  ])
  check(error)
  check(moneyError)
  const oldIds = (old ?? []).map((row) => row.id as string)
  const oldRates = (money?.rates ?? {}) as Record<string, number>

  const rates: Record<string, number> = {}
  const rows = input.items.map((item, index) => {
    const id = item.id && oldIds.includes(item.id) ? item.id : randomUUID()
    const rate = canSeeMoney(v) ? item.rate : oldRates[id]
    if (rate !== null && rate !== undefined) rates[id] = Number(rate)
    return {
      id, order_id: orderId, sort_order: index, qty: item.qty,
      name: item.name.replace(/\s+/g, ' ').trim().slice(0, 200),
      size: clean(item.size, 200),
      description: clean(item.description, 2000),
    }
  })
  check((await v.db.from('order_items').upsert(rows)).error)
  const gone = oldIds.filter((id) => !rows.some((row) => row.id === id))
  if (gone.length > 0) check((await v.db.from('order_items').delete().in('id', gone)).error)

  const total = itemsTotal(rows.map((row) => ({ qty: row.qty, rate: rates[row.id] })))
  check((await v.db.from('order_money').upsert({ order_id: orderId, rates, total, updated_at: new Date().toISOString() })).error)
}

async function log(v: Viewer, orderId: string, type: string, text: string, adminOnly = false): Promise<void> {
  const { error } = await v.db.from('order_activities').insert({ order_id: orderId, type, text, by: v.id, admin_only: adminOnly })
  if (error) console.error('[orders] could not write the timeline', error.message)
}

/** Tells the right people. A failure here never undoes the change itself. */
async function tell(v: Viewer, order: Row & OrderPeople, event: OrderEvent, text: string, staff?: StaffMember[]): Promise<void> {
  try {
    const [everyone, settings] = await Promise.all([staff ?? readStaff(v.db), getOrderSettings()])
    const ids = orderRecipients({
      alerts: settings.alerts, event, actorId: v.id, order,
      staff: everyone.map((p) => ({ id: p.id, role: p.role, role_id: p.role_id, canSee: p.opensOrders && canSeeOrder(p.viewer, order) })),
    })
    if (ids.length === 0) return
    const { error } = await v.db.from('order_notifications').insert(ids.map((user_id) => ({ user_id, order_id: order.id, kind: event, text })))
    if (error) console.error('[orders] could not save notifications', error.message)
  } catch (err) {
    console.error('[orders] could not notify', err)
  }
}

function refresh(id?: string) {
  revalidatePath('/orders')
  revalidatePath('/dashboard')
  if (id) revalidatePath(`/orders/${id}`)
}

export async function createOrder(
  input: OrderInput & { advance?: { amount: number; method?: string | null } | null },
): Promise<{ data: { id: string; order_no: number } | null; error: string | null }> {
  try {
    const v = await viewer()
    if (!v.access.ordersCreate) return { data: null, error: 'Your role cannot take new orders' }
    const problem = orderProblem(input)
    if (problem) return { data: null, error: problem }
    const advance = canSeeMoney(v) && input.advance && input.advance.amount > 0 ? input.advance : null
    if (advance && !(advance.amount <= itemsTotal(input.items))) return { data: null, error: 'The advance is more than the order total' }

    const { staff, values } = await readChoices(v, { ...input, taken_by: input.taken_by || v.id }, null)
    const customer = await findOrAddCustomer(v, input)

    let order: Row | null = null
    try {
      for (let attempt = 0; attempt < 10 && !order; attempt++) {
        const order_no = input.order_no ?? (await readNextNumber(v.db))
        const { data, error } = await v.db
          .from('orders')
          .insert({ ...values, ...customerColumns(input), customer_id: customer.id, order_no, stage: FIRST_STAGE, created_by: v.id })
          .select()
          .single()
        if (error?.code === '23505') {
          if (input.order_no) throw new Refused(`Order number ${input.order_no} is already used`)
          continue // someone took the number at the same moment: take the next one
        }
        check(error)
        order = data
      }
      if (!order) throw new Refused('Could not get an order number. Please try again.')
      await writeItems(v, order.id, input)
    } catch (err) {
      // Leave nothing half-made behind.
      if (order) await v.db.from('orders').delete().eq('id', order.id)
      if (customer.added) await v.db.from('customers').delete().eq('id', customer.id)
      throw err
    }

    await log(v, order.id, 'created', `Order ${order.order_no} placed`)
    if (advance) {
      const { error } = await v.db.from('order_payments').insert({
        order_id: order.id, amount: advance.amount, method: clean(advance.method, 40), paid_on: input.order_date, note: 'Advance', created_by: v.id,
      })
      if (error) return { data: { id: order.id, order_no: order.order_no }, error: `The order is saved, but the advance is not: ${error.message}` }
      await log(v, order.id, 'payment', `Advance of ₹${advance.amount.toLocaleString('en-IN')} received`, true)
    }
    await tell(v, order as Row & OrderPeople, 'new_order', `New order ${order.order_no} for ${order.customer_name}, placed by ${v.name ?? 'someone'}`, staff)
    if (customer.added) revalidatePath('/customers')
    refresh()
    return { data: { id: order.id, order_no: order.order_no }, error: null }
  } catch (err) {
    return { data: null, error: message(err) }
  }
}

const day = (value: string | null | undefined) => (value ? formatDaySlash(value) : 'not set')

export async function updateOrder(id: string, input: OrderInput): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    const before = await readOrder(v, id)
    if (!canEditOrder(v, before)) return { error: 'Your role cannot edit orders' }
    // Someone who does not see the customer's details keeps them as they are.
    const details = v.access.ordersCustomer
      ? customerColumns(input)
      : { ...customerColumns(input), customer_phone: before.customer_phone, address: before.address, city: before.city, state: before.state }
    const problem = orderProblem(input, { needsPhone: v.access.ordersCustomer })
    if (problem) return { error: problem }

    const { staff, values } = await readChoices(v, input, before)
    let customerId = before.customer_id as string
    if (input.customer_id && input.customer_id !== customerId) customerId = (await findOrAddCustomer(v, input)).id

    const { error } = await v.db
      .from('orders')
      .update({ ...values, ...details, customer_id: customerId, order_no: input.order_no ?? before.order_no })
      .eq('id', id)
    if (error?.code === '23505') return { error: `Order number ${input.order_no} is already used` }
    check(error)
    await writeItems(v, id, input)

    const after: Row & OrderPeople = { ...before, ...values, ...details, order_no: input.order_no ?? before.order_no }
    const dates: string[] = []
    for (const [column, label] of [
      ['order_date', 'Order date'], ['factory_delivery_date', 'Factory delivery date'], ['customer_delivery_date', 'Customer delivery date'],
    ] as const) {
      if ((before[column] ?? null) !== (values[column] ?? null)) dates.push(`${label} changed from ${day(before[column])} to ${day(values[column])}`)
    }
    await log(v, id, 'edit', dates.length > 0 ? dates.join('. ') : 'Order details changed')
    const reassigned = values.assigned_to !== null && values.assigned_to !== before.assigned_to
    if (dates.length > 0) await tell(v, after, 'dates', `Order ${after.order_no}, ${after.customer_name}: ${dates.join('. ')}`, staff)
    else if (!reassigned) await tell(v, after, 'edit', `Order ${after.order_no}, ${after.customer_name}: details changed by ${v.name ?? 'someone'}`, staff)
    if (reassigned) {
      const name = staff.find((p) => p.id === values.assigned_to)?.name
      await log(v, id, 'assigned', `Order given to ${name}`)
      await tell(v, after, 'assigned', `Order ${after.order_no} was given to ${name}`, staff)
    }
    refresh(id)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function setOrderStage(id: string, stage: string): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    const order = await readOrder(v, id)
    if (!allStages(await getOrderSettings()).includes(stage)) return { error: 'This stage does not exist any more. Refresh the page.' }
    if (order.stage === stage) return { error: null }
    if ((stage === CANCELLED_STAGE || order.stage === CANCELLED_STAGE) && !canEditOrder(v, order)) {
      return { error: 'Only people who take orders can cancel or reopen one' }
    }
    // Only if it is still at the stage the person was looking at.
    const { data, error } = await v.db.from('orders').update({ stage }).eq('id', id).eq('stage', order.stage).select('id')
    check(error)
    if (!data || data.length === 0) return { error: 'Someone else just moved this order. Refresh and try again.' }
    await log(v, id, 'stage', `${order.stage} → ${stage}`)
    await tell(v, order, 'stage', `Order ${order.order_no}, ${order.customer_name}: now ${stage}`)
    refresh(id)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function addOrderNote(id: string, note: string): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    const order = await readOrder(v, id)
    const text = note.trim().slice(0, 2000)
    if (!text) return { error: 'Write something first' }
    check((await v.db.from('order_activities').insert({ order_id: id, type: 'note', text, by: v.id })).error)
    await tell(v, order, 'note', `Order ${order.order_no}, ${v.name ?? 'someone'}: ${text.slice(0, 140)}`)
    refresh(id)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function assignOrder(id: string, personId: string | null): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    const order = await readOrder(v, id)
    if (!canEditOrder(v, order)) return { error: 'Your role cannot give orders to someone else' }
    const staff = await readStaff(v.db)
    const person = personId ? staff.find((p) => p.id === personId) : null
    if (personId && !person) return { error: 'This person was not found' }
    check((await v.db.from('orders').update({ assigned_to: personId }).eq('id', id)).error)
    const text = person ? `given to ${person.name}` : 'not given to anyone'
    await log(v, id, 'assigned', `Order ${text}`)
    // When it is taken away from someone, that person is told too.
    await tell(v, person ? { ...order, assigned_to: personId } : order, 'assigned', `Order ${order.order_no}, ${order.customer_name}: ${text}`, staff)
    refresh(id)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function deleteOrder(id: string): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    if (v.access.role !== 'admin') return { error: 'Only an admin can delete an order' }
    const order = await readOrder(v, id)
    check((await v.db.from('orders').delete().eq('id', id)).error)
    const photos = ((order.photos ?? []) as string[]).filter((path) => PHOTO_PATH.test(path))
    if (photos.length > 0) await v.db.storage.from(PHOTO_BUCKET).remove(photos)
    refresh()
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

// ---------------------------------------------------------------------------
// Payments (admin only)
// ---------------------------------------------------------------------------

export async function addOrderPayment(
  id: string,
  input: { amount: number; method?: string | null; paid_on: string; note?: string | null },
): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    if (!canSeeMoney(v)) return { error: 'Only an admin can add payments' }
    const order = await readOrder(v, id)
    if (!(Number.isFinite(input.amount) && input.amount > 0)) return { error: 'Enter the amount received' }
    if (!isDay(input.paid_on)) return { error: 'Choose the payment date' }
    const money = (await readMoney(v.db, [id])).get(id)!
    if (money.total <= 0) return { error: 'Add the rates of the items first' }
    if (input.amount > money.due) return { error: `Only ₹${money.due.toLocaleString('en-IN')} is due on this order` }
    check((await v.db.from('order_payments').insert({
      order_id: id, amount: input.amount, method: clean(input.method, 40), paid_on: input.paid_on, note: clean(input.note, 300), created_by: v.id,
    })).error)
    await log(v, id, 'payment', `₹${input.amount.toLocaleString('en-IN')} received${input.method ? ` by ${input.method}` : ''}`, true)
    await tell(v, order, 'payment', `Order ${order.order_no}, ${order.customer_name}: ₹${input.amount.toLocaleString('en-IN')} received`)
    refresh(id)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

export async function removeOrderPayment(id: string, paymentId: string): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    if (!canSeeMoney(v)) return { error: 'Only an admin can remove payments' }
    const order = await readOrder(v, id)
    const { data, error } = await v.db.from('order_payments').delete().eq('id', paymentId).eq('order_id', id).select('amount')
    check(error)
    if (!data || data.length === 0) return { error: 'This payment was not found' }
    await log(v, id, 'payment', `Payment of ₹${Number(data[0].amount).toLocaleString('en-IN')} removed`, true)
    await tell(v, order, 'payment', `Order ${order.order_no}, ${order.customer_name}: payment of ₹${Number(data[0].amount).toLocaleString('en-IN')} removed`)
    refresh(id)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

export interface OrderAlerts {
  reminders: OrderReminder[]
  updates: { id: string; order_id: string; kind: string; text: string; created_at: string; read: boolean }[]
  popupOnLogin: boolean
  showOnDashboard: boolean
  popupOnOrders: boolean
}

/** What this person should know about orders now. Null when they have no access to orders. */
export async function getOrderAlerts(): Promise<OrderAlerts | null> {
  try {
    const current = await getCurrentAccess()
    if (!current || !canOpen(current.access, 'orders')) return null
    const v = await viewer()
    const { alerts } = await getOrderSettings()
    const soon = (days: number) => new Date(Date.parse(`${todayIST()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
    let updatesQuery = v.db.from('order_notifications').select('id, order_id, kind, text, created_at, read_at').eq('user_id', v.id)
    // Someone who is no longer an admin does not keep reading about money.
    if (!canSeeMoney(v)) updatesQuery = updatesQuery.neq('kind', 'payment')
    const [open, updates] = await Promise.all([
      v.db
        .from('orders')
        .select('id, order_no, stage, customer_name, factory_delivery_date, customer_delivery_date, taken_by, assigned_to, created_by')
        .not('stage', 'in', `("${CANCELLED_STAGE}","${DONE_STAGE}")`)
        .or(`factory_delivery_date.lte.${soon(alerts.factoryDays)},customer_delivery_date.lte.${soon(alerts.customerDays)}`)
        .order('order_no')
        .limit(1000),
      updatesQuery.order('created_at', { ascending: false }).limit(50),
    ])
    if (open.error || updates.error) return null
    const mine = ((open.data ?? []) as (Row & OrderPeople)[]).filter(
      (order) => !isClosed(order.stage) && canSeeOrder(v, order) && isTold(alerts, order, { id: v.id, role: v.access.role, role_id: v.roleId }),
    )
    return {
      reminders: orderReminders(mine as never, alerts, todayIST()),
      updates: ((updates.data ?? []) as Row[]).map((row) => ({
        id: row.id, order_id: row.order_id, kind: row.kind, text: row.text, created_at: row.created_at, read: row.read_at !== null,
      })),
      popupOnLogin: alerts.popupOnLogin,
      showOnDashboard: alerts.showOnDashboard,
      popupOnOrders: alerts.popupOnOrders,
    }
  } catch {
    return null
  }
}

export async function markOrderUpdatesRead(ids?: string[]): Promise<{ error: string | null }> {
  try {
    const v = await viewer()
    let query = v.db.from('order_notifications').update({ read_at: new Date().toISOString() }).eq('user_id', v.id).is('read_at', null)
    if (ids) query = query.in('id', ids.filter((id) => UUID.test(id)).slice(0, 100))
    check((await query).error)
    return { error: null }
  } catch (err) {
    return { error: message(err) }
  }
}
