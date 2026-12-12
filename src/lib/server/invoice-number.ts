import 'server-only'

import { createServerClient } from '@supabase/ssr'
import { nextInvoiceSequence } from '@/lib/invoice-number'

/**
 * The next free invoice running number, looking at every invoice in the company.
 *
 * This must not go through the signed-in user's own client: row-level security
 * only shows a salesperson their own invoices, so counting or reading through it
 * produces a number someone else has already used ("duplicate key … invoice_no").
 * Only invoice numbers are read here, nothing else, and nothing is written.
 *
 * Returns null if the service key is not configured or the read fails; the caller
 * then falls back to what the user can see and relies on its retry.
 */
export async function nextCompanyInvoiceSequence(): Promise<number | null> {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!url || !serviceKey) return null

  const service = createServerClient(url, serviceKey, {
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // Numbers only ever go up, so the highest is among the most recently created.
  const { data, error } = await service
    .from('invoices')
    .select('invoice_no')
    .order('created_at', { ascending: false })
    .limit(500)

  if (error) {
    console.error('[invoice-number] could not read invoice numbers', error.message)
    return null
  }
  return nextInvoiceSequence(((data ?? []) as { invoice_no: string | null }[]).map((row) => row.invoice_no))
}
