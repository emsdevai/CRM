// CSV files that open correctly in Excel, Google Sheets and Numbers. Import-free,
// so the same code runs in the browser and in the tests.

export type Cell = string | number | boolean | null | undefined

// The mark that makes Excel read the file as UTF-8 (₹ and Hindi show correctly).
const BOM = '\uFEFF'

/** "+91 98765 43210", "-5", "+12.50": digits and spaces only, so no sum can hide in it. */
const PLAIN_NUMBER = /^[+-]?\d[\d ]*(\.\d+)?$/

/**
 * A spreadsheet runs a cell that starts with = + - or @ as a formula, and a lead
 * can type anything into their name. An apostrophe in front keeps such a cell as
 * text. Phone numbers and negative numbers are left as they are.
 */
export function safeText(value: string): string {
  if (/^[=@\t\r\n]/.test(value)) return `'${value}`
  if (/^[+-]/.test(value) && !PLAIN_NUMBER.test(value)) return `'${value}`
  return value
}

function cellText(cell: Cell): string {
  if (cell === null || cell === undefined) return ''
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : ''
  if (typeof cell === 'boolean') return cell ? 'Yes' : 'No'
  const text = safeText(cell)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(headings: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return BOM + [headings, ...rows].map((row) => `${row.map(cellText).join(',')}\r\n`).join('')
}
