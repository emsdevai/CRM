import { toISTDate } from './utils/dates'

/** Display number for a quotation: "57/26-27" once numbered, short id before that. */
export function quotationLabel(quotation: { id: string; quote_no?: string | null }): string {
  return quotation.quote_no?.trim() || quotation.id.slice(0, 8).toUpperCase()
}

/** The date a quotation carries: the one chosen on it, else the day it was made. */
export function quotationDay(quotation: { quotation_date?: string | null; created_at: string }): string {
  return quotation.quotation_date || toISTDate(quotation.created_at)
}
