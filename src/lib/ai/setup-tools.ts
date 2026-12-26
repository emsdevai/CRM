import 'server-only'

import { z } from 'zod'
import { addOrderNote, getOrder, getOrders, setOrderStage } from '@/lib/actions/orders'
import { changeList } from '@/lib/actions/setup'
import { LIST_LABELS, type ListChange, type ListKind } from '@/lib/lists'
import { allStages } from '@/lib/orders'
import { getOrderSettings } from '@/lib/server/setup'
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

export const SETUP_TOOLS = [searchOrders, getOrderTool, updateOrderTool, changeListTool] as const
