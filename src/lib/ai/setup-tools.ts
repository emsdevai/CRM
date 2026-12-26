import 'server-only'

import { z } from 'zod'
import { addOrderNote, createOrder, getOrder, getOrderOptions, getOrders, searchOrderCustomers, setOrderStage } from '@/lib/actions/orders'
import { changeList } from '@/lib/actions/setup'
import { LIST_LABELS, type ListChange, type ListKind } from '@/lib/lists'
import { getCurrentAccess } from '@/lib/server/access'
import { allStages } from '@/lib/orders'
import { getOrderSettings } from '@/lib/server/setup'
import { todayIST } from '@/lib/utils/dates'
import type { WriteTool } from '@/lib/ai/write-tools'

// Orders and the admin's drop-down lists, for the assistant. Each tool calls the
// same server action as the screen, so the screen's rules apply.

function defineTool<Schema extends z.ZodType, const Name extends string>(tool: WriteTool<Schema, Name>): WriteTool<Schema, Name> {
  return tool
}

const searchOrders = defineTool({
  name: 'search_orders',
  label: 'Looking at orders',
  description:
    'Lists custom orders (furniture made to order between the showroom and the factory), newest first: number, customer, items, stage, department and dates. Search by order number, customer name or mobile. For open orders by date or late ones use open_only.',
  schema: z
    .object({
      search: z.string().trim().min(1).max(80).optional().describe('Order number, customer name or mobile.'),
      stage: z.string().trim().max(40).optional().describe('Only orders in this stage.'),
      open_only: z.boolean().optional().describe('Leave out delivered and cancelled orders. Sorted by customer delivery date.'),
    })
    .strict(),
  async run(_ctx, input) {
    const stages = allStages(await getOrderSettings())
    const stage = input.stage && stages.find((name) => name.toLowerCase() === input.stage?.toLowerCase())
    if (input.stage && !stage) return { error: `There is no stage "${input.stage}". The stages are: ${stages.join(', ')}.` }
    const { data, count, error } = await getOrders({ search: input.search, stage: stage || undefined, openOnly: input.open_only })
    if (error) return { error }
    const rows = input.open_only
      ? [...data].sort((a, b) => (a.customer_delivery_date ?? '9999').localeCompare(b.customer_delivery_date ?? '9999'))
      : data
    return {
      total: count,
      stages,
      orders: rows.slice(0, 30).map((order) => ({
        order_no: order.order_no,
        customer: order.customer_name,
        items: order.items,
        stage: order.stage,
        department: order.department,
        order_date: order.order_date,
        factory_delivery_date: order.factory_delivery_date,
        customer_delivery_date: order.customer_delivery_date,
        taken_by: order.taken_by,
        given_to: order.assigned_to,
        ...(order.money ? { total: order.money.total, balance: order.money.due } : {}),
        order_id: order.id,
        link: `/orders/${order.id}`,
      })),
    }
  },
})

const getOrderTool = defineTool({
  name: 'get_order',
  label: 'Opening the order',
  description: 'One order in full: items with sizes, instructions, dates, department, and the last notes and changes. Needs the order_id from search_orders.',
  schema: z.object({ order_id: z.string().uuid() }).strict(),
  async run(_ctx, input) {
    const { data: order, error } = await getOrder(input.order_id)
    if (error || !order) return { error: error ?? 'Order not found' }
    return {
      order_no: order.order_no,
      customer: order.customer_name,
      customer_details: order.customer,
      stage: order.stage,
      department: order.department,
      order_date: order.order_date,
      factory_delivery_date: order.factory_delivery_date,
      customer_delivery_date: order.customer_delivery_date,
      instructions: order.instructions,
      items: order.items.map(({ name, size, description, qty, rate }) => ({ name, size, description, qty, ...(rate !== null ? { rate } : {}) })),
      photos: order.photos.length,
      history: order.activities.slice(0, 15).map(({ type, text, created_at }) => ({ type, text, at: created_at })),
      ...(order.money ? { total: order.money.total, paid: order.money.paid, balance: order.money.due } : {}),
      link: `/orders/${order.id}`,
    }
  },
})

/** The entry the user meant: the same name, or the only one that contains it. */
function pick<T extends { name: string }>(entries: T[], said: string): T | null {
  const wanted = said.trim().toLowerCase()
  const same = entries.filter((entry) => entry.name.trim().toLowerCase() === wanted)
  if (same.length === 1) return same[0]
  const near = entries.filter((entry) => entry.name.toLowerCase().includes(wanted))
  return same.length === 0 && near.length === 1 ? near[0] : null
}

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const NOTHING_SAVED = 'Nothing was saved.'

const createOrderTool = defineTool({
  name: 'create_order',
  label: 'Saving the order',
  description:
    'Saves a new custom order (furniture to be made for a customer) in Orders and tells the factory and the others. Returns its order number; without an order number nothing was saved. Not for quotations, invoices or leads. Call it once per order.',
  schema: z
    .object({
      customer_name: z.string().trim().min(1).max(200),
      customer_phone: z.string().trim().max(30).optional().describe('Exactly as given. Needed for a new customer; may be left out for one who is already in Customers.'),
      address: z.string().trim().max(500).optional(),
      city: z.string().trim().max(100).optional(),
      state: z.string().trim().max(100).optional(),
      items: z
        .array(
          z
            .object({
              name: z.string().trim().min(1).max(200).describe('What is to be made, for example "3 seater sofa".'),
              qty: z.number().int().min(1).max(100_000).default(1),
              size: z.string().trim().max(200).optional(),
              description: z.string().trim().max(2000).optional().describe('Wood, colour, fabric, polish and other details of this item.'),
              rate: z.number().min(0).optional().describe('Price of one piece in rupees, only if the user said it. Admin only.'),
            })
            .strict(),
        )
        .min(1)
        .max(50),
      order_date: isoDay.optional().describe('Left out = today.'),
      customer_delivery_date: isoDay.optional().describe('When the customer gets it. "Delivery" without more means this one.'),
      factory_delivery_date: isoDay.optional().describe('When the factory has to finish it. Only if the user said it.'),
      department: z.string().trim().max(60).optional().describe('Factory department, only if the user said it.'),
      given_to: z.string().trim().max(100).optional().describe('Name of the staff member the order is given to, only if the user said it.'),
      taken_by: z.string().trim().max(100).optional().describe('Name of the staff member who took the order; left out = the user.'),
      instructions: z.string().trim().max(3000).optional(),
      order_no: z.number().int().min(1).max(9_999_999).optional().describe('Only if the user gave a number; otherwise the next one is used.'),
      advance: z.object({ amount: z.number().positive(), method: z.string().trim().max(40).optional() }).strict().optional().describe('Money received with the order. Admin only; needs rates.'),
      make_again: z.boolean().optional().describe('True only after the user confirmed they want a second, identical order today.'),
    })
    .strict(),
  async run(_ctx, input) {
    const [current, { data: options, error: optionsError }] = await Promise.all([getCurrentAccess(), getOrderOptions()])
    if (optionsError || !options) return { error: `${optionsError ?? 'Orders could not be opened'}. ${NOTHING_SAVED}` }
    if (!current?.access.ordersCreate) return { error: `This user's role cannot take new orders. ${NOTHING_SAVED}` }
    const admin = current.access.role === 'admin'

    // ── Names to entries of the lists ──
    const department = input.department ? pick(options.departments, input.department) : null
    if (input.department && !department) return { error: `No single department matches "${input.department}". The departments are: ${options.departments.map((d) => d.name).join(', ')}. ${NOTHING_SAVED}` }
    const people: Record<'given_to' | 'taken_by', string | null> = { given_to: null, taken_by: null }
    for (const field of ['given_to', 'taken_by'] as const) {
      const said = input[field]
      if (!said) continue
      const person = pick(options.people, said)
      if (!person) return { error: `No single staff member matches "${said}". The staff are: ${options.people.map((p) => p.name).join(', ')}. ${NOTHING_SAVED}` }
      people[field] = person.id
    }

    // ── The customer: found by number, or by name when no number was given ──
    const digits = (input.customer_phone ?? '').replace(/\D/g, '')
    if (input.customer_phone && digits.length < 10) return { error: `The mobile number "${input.customer_phone}" is not complete (10 digits are needed). ${NOTHING_SAVED}` }
    const name = input.customer_name.replace(/\s+/g, ' ').trim()
    const isSame = (other: string | null) => (other ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === name.toLowerCase()
    const found = await searchOrderCustomers(digits ? digits.slice(-10) : name)
    const same = found.filter((customer) => isSame(customer.name))
    const known = same.length === 1 ? same[0] : null
    if (digits && !known && found.length > 0) {
      return { error: `This mobile number already belongs to the customer ${found.map((c) => c.name).join(', ')}. If that is the same person, call create_order again with exactly that name; if not, ask for the right number. ${NOTHING_SAVED}` }
    }
    if (!digits && !known) {
      if (found.length === 0) return { error: `${name} is not in Customers yet: ask for the mobile number. ${NOTHING_SAVED}` }
      return { error: `More than one customer could be meant: ${found.map((c) => `${c.name} (${c.phone ?? 'no number'}${c.city ? `, ${c.city}` : ''})`).join('; ')}. Ask which one, then call create_order with that name and number. ${NOTHING_SAVED}` }
    }
    if (known && (known.phone ?? '').replace(/\D/g, '').length < 10 && !digits) return { error: `${known.name} has no mobile number saved: ask for it. ${NOTHING_SAVED}` }

    // ── Asked for twice? ──
    const orderDate = input.order_date ?? todayIST()
    if (!input.make_again) {
      const listed = input.items.map((item) => (item.qty > 1 ? `${item.qty} × ${item.name}` : item.name)).join(', ').toLowerCase()
      const { data: earlier } = await getOrders({ search: known?.name ?? name })
      const twin = earlier.find((order) => order.order_date === orderDate && isSame(order.customer_name) && order.items.toLowerCase() === listed)
      if (twin) return { already_exists: true, order_no: twin.order_no, link: `/orders/${twin.id}`, message: 'The same order for this customer was already saved with this date. No second one was made. Call again with make_again only if the user confirms they want another.' }
    }

    const { data, error } = await createOrder({
      order_no: input.order_no ?? null,
      order_date: orderDate,
      customer_delivery_date: input.customer_delivery_date ?? null,
      factory_delivery_date: input.factory_delivery_date ?? null,
      customer_id: known?.id ?? null,
      customer_name: known?.name ?? name,
      customer_phone: input.customer_phone ?? known?.phone ?? null,
      address: input.address ?? known?.address ?? null,
      city: input.city ?? known?.city ?? null,
      state: input.state ?? known?.state ?? null,
      department_id: department?.id ?? null,
      taken_by: people.taken_by,
      assigned_to: people.given_to,
      instructions: input.instructions ?? null,
      items: input.items.map((item) => ({ name: item.name, qty: item.qty, size: item.size ?? null, description: item.description ?? null, rate: admin ? (item.rate ?? null) : null })),
      advance: admin && input.advance ? input.advance : null,
    })
    if (!data) return { error: `${error ?? 'The order could not be saved'}. ${NOTHING_SAVED}` }
    const ignored = !admin && (input.advance || input.items.some((item) => item.rate !== undefined))
    return {
      created: true,
      order_no: data.order_no,
      link: `/orders/${data.id}`,
      customer: known?.name ?? name,
      customer_delivery_date: input.customer_delivery_date ?? null,
      factory_delivery_date: input.factory_delivery_date ?? null,
      department: department?.name ?? null,
      ...(error ? { problem: error } : {}),
      ...(ignored ? { not_saved: 'Rates and the advance: only an admin can enter money on orders.' } : {}),
    }
  },
})

const updateOrderTool = defineTool({
  name: 'update_order',
  label: 'Updating the order',
  description: 'Moves an order to another stage and / or writes a note on it. Needs the order_id from search_orders; the stage must be one of the stages that tool lists.',
  schema: z
    .object({
      order_id: z.string().uuid(),
      stage: z.string().trim().min(1).max(40).optional(),
      note: z.string().trim().min(1).max(2000).optional().describe("The note in the user's own words and language."),
    })
    .strict(),
  async run(_ctx, input) {
    if (!input.stage && !input.note) return { error: 'Nothing to change was given.' }
    const done: string[] = []
    if (input.stage) {
      const stages = allStages(await getOrderSettings())
      const stage = stages.find((name) => name.toLowerCase() === input.stage?.toLowerCase())
      if (!stage) return { error: `There is no stage "${input.stage}". The stages are: ${stages.join(', ')}. Nothing was changed.` }
      const { error } = await setOrderStage(input.order_id, stage)
      if (error) return { error }
      done.push(`stage → ${stage}`)
    }
    if (input.note) {
      const { error } = await addOrderNote(input.order_id, input.note)
      if (error) return { error: `The note was not saved: ${error}`, done }
      done.push('note added')
    }
    return { updated: true, done, link: `/orders/${input.order_id}` }
  },
})

const changeListTool = defineTool({
  name: 'change_list',
  label: 'Changing the list',
  description:
    'Admin only. Changes what the drop-downs offer: adds, renames or removes a category, subcategory, material, product type or lead source, or sets the GST % new products in a category start with. A subcategory always needs its category.',
  schema: z
    .object({
      action: z.enum(['add', 'rename', 'remove', 'set_gst']),
      kind: z.enum(Object.keys(LIST_LABELS) as [ListKind, ...ListKind[]]),
      name: z.string().trim().min(1).max(60).describe('The entry to add, rename, remove or set the GST of.'),
      new_name: z.string().trim().min(1).max(60).optional().describe('For rename.'),
      category: z.string().trim().min(1).max(60).optional().describe('For a subcategory: the category it is under.'),
      gst: z.number().min(0).max(100).optional().describe('For set_gst, or when adding a category.'),
    })
    .strict(),
  async run(_ctx, input) {
    const { action, kind, name, category } = input
    let change: ListChange
    if (action === 'add') change = { action, kind, name, category, gst: input.gst }
    else if (action === 'remove') change = { action, kind, name, category }
    else if (action === 'rename') {
      if (!input.new_name) return { error: 'new_name is needed to rename. Nothing was changed.' }
      change = { action, kind, name, newName: input.new_name, category }
    } else {
      if (kind !== 'category' || input.gst === undefined) return { error: 'set_gst needs kind "category" and gst. Nothing was changed.' }
      change = { action, kind, name, gst: input.gst }
    }
    const { data, error } = await changeList(change)
    if (error || !data) return { error: error ?? 'Not saved' }
    return { saved: true, lists: data }
  },
})

export const SETUP_TOOLS = [searchOrders, getOrderTool, createOrderTool, updateOrderTool, changeListTool] as const
