'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { DELIVERY_STATUSES } from '@/lib/delivery'
import { getSessionContext, isMissingColumnError } from '@/lib/server/context'
import {
  fetchDeliveries,
  fetchDeliverySummary,
  type DeliveryQuery,
  type DeliveryResult,
  type DeliverySummary,
} from '@/lib/server/deliveries'
import { formatDay12, todayIST } from '@/lib/utils/dates'

const SETUP_MESSAGE =
  'Delivery tracking is not set up yet. Ask an admin to run migration 0015 in Supabase.'

export async function getDeliveries(query: DeliveryQuery = {}): Promise<DeliveryResult> {
  const ctx = await getSessionContext()
  if (!ctx) return { data: [], error: 'Not authenticated', setupRequired: false }
  return fetchDeliveries(ctx, query)
}

export async function getDeliverySummary(): Promise<DeliverySummary | null> {
  const ctx = await getSessionContext()
  if (!ctx) return null
  return fetchDeliverySummary(ctx)
}

const updateSchema = z
  .object({
    delivery_status: z.enum(DELIVERY_STATUSES).optional(),
    expected_delivery_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date')
      .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()), 'Use a valid date')
      .refine((value) => value >= '2020-01-01' && value <= '2100-12-31', 'That date looks wrong — check the year')
      .nullable()
      .optional(),
    delivery_notes: z.string().trim().max(500, 'Keep the note under 500 characters').nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Nothing to update',
  })

export type DeliveryUpdateInput = z.input<typeof updateSchema>

export async function updateDelivery(
  invoiceId: string,
  input: DeliveryUpdateInput,
): Promise<{ error: string | null }> {
  const ctx = await getSessionContext()
  if (!ctx) return { error: 'Not authenticated' }

  if (!z.string().uuid().safeParse(invoiceId).success) return { error: 'Invalid invoice' }

  const parsed = updateSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input' }
  const changes = parsed.data

  const { data: current, error: readError } = await ctx.supabase
    .from('invoices')
    .select('id, invoice_no, lead_id, delivery_status, expected_delivery_date')
    .eq('id', invoiceId)
    .maybeSingle()

  if (readError) {
    return { error: isMissingColumnError(readError) ? SETUP_MESSAGE : readError.message }
  }
  if (!current) return { error: 'Invoice not found' }

  const update: Record<string, unknown> = {}
  const activity: string[] = []

  if (changes.delivery_status !== undefined && changes.delivery_status !== current.delivery_status) {
    update.delivery_status = changes.delivery_status
    // delivered_at mirrors the status so reports never show a delivered order without a date
    update.delivered_at = changes.delivery_status === 'Delivered' ? new Date().toISOString() : null
    activity.push(`delivery status → ${changes.delivery_status}`)
  }

  if (
    changes.expected_delivery_date !== undefined &&
    changes.expected_delivery_date !== current.expected_delivery_date
  ) {
    update.expected_delivery_date = changes.expected_delivery_date
    activity.push(
      changes.expected_delivery_date
        ? `delivery date → ${formatDay12(changes.expected_delivery_date)}`
        : 'delivery date cleared',
    )
  }

  if (changes.delivery_notes !== undefined) {
    update.delivery_notes = changes.delivery_notes || null
  }

  if (Object.keys(update).length === 0) return { error: null }

  // `.select()` makes a silent RLS rejection visible: no row back means not allowed.
  const { data: updated, error: updateError } = await ctx.supabase
    .from('invoices')
    .update(update)
    .eq('id', invoiceId)
    .select('id')

  if (updateError) {
    return { error: isMissingColumnError(updateError) ? SETUP_MESSAGE : updateError.message }
  }
  if (!updated?.length) return { error: 'You do not have permission to update this order' }

  // Audit trail on the lead timeline. Best effort — never fail the update over it.
  if (current.lead_id && activity.length > 0) {
    await ctx.supabase.from('lead_activities').insert({
      lead_id: current.lead_id,
      type: 'order',
      text: `Invoice ${current.invoice_no}: ${activity.join(', ')} (${formatDay12(todayIST())})`,
      by: ctx.userId,
    })
  }

  revalidatePath('/deliveries')
  revalidatePath('/dashboard')
  revalidatePath('/invoices')
  revalidatePath(`/invoices/${invoiceId}`)
  return { error: null }
}
