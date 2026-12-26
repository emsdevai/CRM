import { NextResponse } from 'next/server'
import { canSeeOrder, isTold, orderReminders, CANCELLED_STAGE, DONE_STAGE, type DatedOrder, type OrderPeople } from '@/lib/orders'
import { reminderMessage } from '@/lib/push'
import { readStaff } from '@/lib/server/order-staff'
import { sendToDevices, type Device } from '@/lib/server/push'
import { createServiceClient } from '@/lib/server/service-client'
import { getOrderSettings } from '@/lib/server/setup'
import { addDays, todayIST } from '@/lib/utils/dates'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Called by Vercel every morning (vercel.json): tells each person's devices which
 *  delivery dates are near or past. Each device is told once a day and the answer
 *  says nothing, so it does no harm when someone else opens this address. */
export async function GET() {
  const done = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  if (hour < 8 || !process.env.SUPABASE_SERVICE_ROLE_KEY) return done

  try {
    const db = createServiceClient()
    const today = todayIST()
    // Marked first and in one step, so two calls at once cannot both send.
    const { data: devices, error } = await db
      .from('push_subscriptions')
      .update({ reminded_on: today })
      .or(`reminded_on.is.null,reminded_on.lt.${today}`)
      .select('user_id, endpoint, p256dh, auth')
    if (error || !devices || devices.length === 0) return done // also before database file 0028

    const { alerts } = await getOrderSettings()
    const [staff, { data: orders, error: ordersError }] = await Promise.all([
      readStaff(db),
      db.from('orders')
        .select('id, order_no, stage, customer_name, factory_delivery_date, customer_delivery_date, taken_by, assigned_to, created_by')
        .not('stage', 'in', `("${CANCELLED_STAGE}","${DONE_STAGE}")`)
        .or(`factory_delivery_date.lte.${addDays(today, alerts.factoryDays)},customer_delivery_date.lte.${addDays(today, alerts.customerDays)}`)
        .order('order_no')
        .limit(1000),
    ])
    if (ordersError) throw ordersError

    await Promise.all(staff.filter((person) => person.opensOrders).map(async (person) => {
      const mine = (devices as Device[]).filter((device) => device.user_id === person.id)
      if (mine.length === 0) return
      const theirs = ((orders ?? []) as (DatedOrder & OrderPeople)[]).filter((order) => canSeeOrder(person.viewer, order) && isTold(alerts, order, person))
      const message = reminderMessage(orderReminders(theirs, alerts, today), today)
      if (message) await sendToDevices(db, mine, message)
    }))
  } catch (err) {
    console.error('[orders] morning reminders failed', (err as Error).message)
  }
  return done
}
