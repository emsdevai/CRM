/** Display number for a quotation: "57/26-27" once numbered, short id before that. */
export function quotationLabel(quotation: { id: string; quote_no?: string | null }): string {
  return quotation.quote_no?.trim() || quotation.id.slice(0, 8).toUpperCase()
}
