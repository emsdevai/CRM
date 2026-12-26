import { NextResponse } from 'next/server'
import { getOrderAlerts } from '@/lib/actions/orders'

export const dynamic = 'force-dynamic'

/** Asked for in the background every couple of minutes, so it is a plain request:
 *  server actions wait for one another and would hold up a save. */
export async function GET() {
  return NextResponse.json(await getOrderAlerts(), { headers: { 'Cache-Control': 'no-store' } })
}
