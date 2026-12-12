// Invoice numbers look like JB/2026/1042: a running number that never repeats,
// prefixed with the year the invoice was raised. Import-free so it can be tested.

export const FIRST_INVOICE_SEQUENCE = 1001

/** The running number at the end of an invoice number, or null if there is none. */
export function parseInvoiceSequence(invoiceNo: string | null | undefined): number | null {
  const match = /(\d+)\s*$/.exec(invoiceNo ?? '')
  if (!match) return null
  const value = Number(match[1])
  return Number.isSafeInteger(value) ? value : null
}

/** One more than the highest running number in use; 1001 when there are no invoices yet. */
export function nextInvoiceSequence(existingInvoiceNos: Array<string | null | undefined>): number {
  let highest = FIRST_INVOICE_SEQUENCE - 1
  for (const invoiceNo of existingInvoiceNos) {
    const sequence = parseInvoiceSequence(invoiceNo)
    if (sequence !== null && sequence > highest) highest = sequence
  }
  return highest + 1
}

export function formatInvoiceNo(year: number | string, sequence: number): string {
  return `JB/${year}/${String(sequence).padStart(4, '0')}`
}
