import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { invoiceSharePath, quotationSharePath } from '@/lib/share-link'
import { withGstView, type GstView } from '@/lib/gst-view'
import { shareSecret } from '@/lib/server/share-secret'
import { quotationLabel } from '@/lib/quotation'
import { whatsappNumber, type SharedDocumentKind } from '@/lib/whatsapp'

// =============================================================================
// Who a quotation or invoice is sent to on WhatsApp, and the customer's link to
// it — worked out the same way as the "Send on WhatsApp" button on the
// document's own page, for the assistant and the /send/… link it replies with.
// =============================================================================

export interface SendTarget {
  kind: SharedDocumentKind
  id: string
  /** The quotation or invoice number as printed on it. */
  number: string
  customerName: string | null
  /** WhatsApp number with country code, digits only; null when none usable is on record. */
  whatsappTo: string | null
  /** Where that number is kept, so it can be corrected in the right place. */
  phoneFrom: 'billing details' | 'customer' | 'lead' | null
  /** "/q/<code>" or "/i/<code>"; null when the server cannot sign links. */
  sharePath: string | null
  /** Quotation stage or invoice payment status. */
  status: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Party = { name?: string | null; phone?: string | null } | null

/** Null when the document does not exist or the signed-in person cannot see it. */
export async function readSendTarget(
  supabase: SupabaseClient,
  kind: SharedDocumentKind,
  id: string,
): Promise<SendTarget | null> {
  if (!UUID.test(id)) return null
  const { data } = await supabase
    .from(kind === 'quotation' ? 'quotations' : 'invoices')
    .select('*, lead:leads(name, phone), customer:customers(name, phone)')
    .eq('id', id)
    .maybeSingle()
  if (!data) return null

  const record = data as Record<string, any>
  const billedTo = (record.billed_to && typeof record.billed_to === 'object' ? record.billed_to : null) as Party
  const customer = (record.customer ?? null) as Party
  const lead = (record.lead ?? null) as Party

  // Same order as the document's page: what is printed on it, then the customer, then the lead.
  const phoneFrom = billedTo?.phone ? 'billing details' : customer?.phone ? 'customer' : lead?.phone ? 'lead' : null
  const phone = billedTo?.phone || customer?.phone || lead?.phone || null
  const customerName =
    kind === 'invoice'
      ? billedTo?.name?.trim() || customer?.name || lead?.name || null
      : lead?.name ?? customer?.name ?? null

  const secret = shareSecret()
  return {
    kind,
    id,
    number: kind === 'quotation' ? quotationLabel(record as { id: string; quote_no?: string | null }) : String(record.invoice_no ?? ''),
    customerName,
    whatsappTo: whatsappNumber(phone),
    phoneFrom,
    sharePath: secret ? (kind === 'quotation' ? quotationSharePath(id, secret) : invoiceSharePath(id, secret)) : null,
    status: (kind === 'quotation' ? record.stage : record.payment_status) ?? null,
  }
}

/** The link the assistant replies with; opening it leads to the customer's WhatsApp chat. */
export const sendPath = (kind: SharedDocumentKind, id: string, gstView: GstView | null = null) =>
  withGstView(`/send/${kind}/${id}`, kind === 'quotation' ? gstView : null)
