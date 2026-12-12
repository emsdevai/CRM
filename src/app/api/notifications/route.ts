import { getSessionContext } from '@/lib/server/context'
import { buildNotificationFeed } from '@/lib/server/notifications'

// Always per-user and live — never cache.
export const dynamic = 'force-dynamic'

export async function GET() {
  const ctx = await getSessionContext()
  if (!ctx) {
    return Response.json({ error: 'Not authenticated' }, { status: 401 })
  }

  try {
    const feed = await buildNotificationFeed(ctx)
    return Response.json(feed, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[notifications] failed to build feed', error)
    return Response.json({ error: 'Could not load notifications' }, { status: 500 })
  }
}
