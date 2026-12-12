// =============================================================================
// "Speak or type, and the lead form fills itself."
//
// The model reads what the salesperson said ("Ramesh ji from Hiran Magri wants
// an L-shape sofa, budget fifty thousand, number 98290…") and returns the
// fields below. Nothing here talks to the network: this file holds what the
// model is asked for and the check on what comes back, so both can be tested.
// =============================================================================

export interface LeadDraft {
  name?: string
  phone?: string
  email?: string
  city?: string
  state?: string
  address?: string
  source?: string
  interested_categories?: string[]
  estimated_value?: number
  notes?: string
}

export const LEAD_DRAFT_MAX_INPUT = 2000

export function leadDraftInstructions(categories: readonly string[], sources: readonly string[]): string {
  return [
    'You fill in a new-lead form for a furniture showroom in Udaipur, India (Jangid Brothers).',
    'The text is what a salesperson said or typed about a walk-in or caller. It may be in English, Hindi, Hinglish, Mewari or any mix, and may come from speech recognition, so expect spelling mistakes.',
    'Return only what the text actually says. Leave a field as an empty string (or 0, or an empty list) when it is not mentioned. Never invent a phone number, name or amount.',
    'Rules:',
    '- name: the customer\'s name in Latin letters, without "ji", "sir", "madam".',
    '- phone: digits only. Indian mobile numbers are 10 digits; drop +91 or a leading 0. Spoken digits ("nine eight two nine…", "नौ आठ दो नौ…") become digits.',
    '- city and state: only if mentioned. A known locality of Udaipur (Hiran Magri, Sukher, Fatehpura, …) means city "Udaipur", state "Rajasthan", and the locality goes in address.',
    '- estimated_value: the budget in rupees as a number ("50 hazaar" = 50000, "1.5 lakh" = 150000, "dedh lakh" = 150000). 0 if not mentioned.',
    `- interested_categories: zero or more of exactly these: ${categories.join(' | ')}.`,
    `- source: one of exactly these, or empty: ${sources.join(' | ')}. A person who came to the showroom is "Walk-in".`,
    '- notes: one or two short sentences in English with everything else useful (the product wanted, size, colour, timeline, follow-up asked for). Empty if there is nothing else.',
  ].join('\n')
}

/** JSON Schema the model's answer must follow (strict structured output). */
export function leadDraftSchema(categories: readonly string[], sources: readonly string[]) {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'name', 'phone', 'email', 'city', 'state', 'address',
      'source', 'interested_categories', 'estimated_value', 'notes',
    ],
    properties: {
      name: { type: 'string' },
      phone: { type: 'string' },
      email: { type: 'string' },
      city: { type: 'string' },
      state: { type: 'string' },
      address: { type: 'string' },
      source: { type: 'string', enum: ['', ...sources] },
      interested_categories: { type: 'array', items: { type: 'string', enum: [...categories] } },
      estimated_value: { type: 'number' },
      notes: { type: 'string' },
    },
  } as const
}

const clean = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''

/**
 * Checks what the model returned before any of it reaches the form: unknown
 * choices are dropped, the phone is reduced to a plausible number, lengths are
 * capped. Fields with nothing in them are left out, so they do not overwrite
 * what the user has already typed.
 */
export function cleanLeadDraft(
  raw: unknown,
  categories: readonly string[],
  sources: readonly string[],
): LeadDraft {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const input = raw as Record<string, unknown>
  const draft: LeadDraft = {}

  const name = clean(input.name, 120)
  if (name) draft.name = name

  let digits = clean(input.phone, 40).replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length >= 10 && digits.length <= 15) draft.phone = digits

  const email = clean(input.email, 160)
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) draft.email = email.toLowerCase()

  const city = clean(input.city, 80)
  if (city) draft.city = city
  const state = clean(input.state, 80)
  if (state) draft.state = state
  const address = clean(input.address, 300)
  if (address) draft.address = address

  const source = clean(input.source, 60)
  const knownSource = sources.find((item) => item.toLowerCase() === source.toLowerCase())
  if (knownSource) draft.source = knownSource

  if (Array.isArray(input.interested_categories)) {
    const picked = categories.filter((category) =>
      (input.interested_categories as unknown[]).some(
        (item) => typeof item === 'string' && item.trim().toLowerCase() === category.toLowerCase(),
      ),
    )
    if (picked.length > 0) draft.interested_categories = picked
  }

  const value = Number(input.estimated_value)
  if (Number.isFinite(value) && value > 0 && value <= 1e9) draft.estimated_value = Math.round(value)

  const notes = clean(input.notes, 600)
  if (notes) draft.notes = notes

  return draft
}
