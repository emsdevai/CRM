// How GST is written on a quotation. The figures behind all three are the same;
// only the way they are shown to the customer changes.
//
//   included   "Show GST amounts": rates before GST, GST worked out in rupees,
//              Grand Total with GST
//   extra      rates before GST, "EXTRA" in place of the GST amounts, total before GST
//   inclusive  rates and totals already with GST in them, "INCLUSIVE" in place of
//              the GST amounts; the Grand Total is the same as in "included"
//
// No imports, so it can be used in the browser, on the server and in the tests.

export type GstView = 'included' | 'extra' | 'inclusive'

export const GST_VIEWS: { value: GstView; label: string; short: string; toolbar: string; hint: string }[] = [
  { value: 'included', label: 'GST amounts shown', short: 'GST amounts', toolbar: 'Show GST amounts', hint: 'GST is shown in rupees and added in the Grand Total.' },
  { value: 'extra', label: 'GST extra', short: 'GST extra', toolbar: 'GST Extra', hint: 'Prices are before GST; "EXTRA" is printed for GST.' },
  { value: 'inclusive', label: 'GST inclusive', short: 'GST inclusive', toolbar: 'GST Inclusive', hint: 'GST is already inside every price; "INCLUSIVE" is printed for GST.' },
]

/** Null when it is not one of the three. */
export function parseGstView(value: unknown): GstView | null {
  return GST_VIEWS.find((view) => view.value === value)?.value ?? null
}

/** The view asked for, else the company's setting, else the amounts. */
export function resolveGstView(asked: unknown, companySetting: unknown): GstView {
  return parseGstView(asked) ?? parseGstView(companySetting) ?? 'included'
}

/** Adds the view to a path of ours ("/q/<code>" → "/q/<code>?gst=inclusive"). */
export function withGstView(path: string, view: GstView | null): string {
  if (!view) return path
  return `${path}${path.includes('?') ? '&' : '?'}gst=${view}`
}

const likeCase = (sample: string) =>
  sample === sample.toUpperCase() ? 'INCLUSIVE' : sample === sample.toLowerCase() ? 'inclusive' : 'Inclusive'

/**
 * "GST Extra. 18%" → "GST Inclusive. 18%", also "GST @ 18% extra" and "GST will be
 * extra". Other uses of the word ("Freight extra") are left alone.
 */
export function gstInclusiveTerm(term: string): string {
  return term.replace(
    /(\bgst\b[\s\d@%:()\-–]*(?:(?:is|will|be|shall|charged|as|at)\s+)*)(extra)\b(?!\s+charge)/gi,
    (_match, before: string, word: string) => before + likeCase(word),
  )
}
