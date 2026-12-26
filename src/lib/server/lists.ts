import 'server-only'

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { DEFAULT_LISTS, readLists, type Lists } from '@/lib/lists'

/** The admin's drop-down lists, or the built-in ones when none were saved. One read per request. */
export const getLists = cache(async (): Promise<Lists> => {
  try {
    const supabase = await createClient()
    const { data } = await supabase.from('business_settings').select('value').eq('key', 'lists').maybeSingle()
    return readLists((data as { value?: unknown } | null)?.value)
  } catch {
    return DEFAULT_LISTS
  }
})
