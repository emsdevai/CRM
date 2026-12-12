import OpenAI from 'openai'
import { z } from 'zod'
import { getSessionContext, isMissingRelationError } from '@/lib/server/context'
import { FURNITURE_CATEGORIES, LEAD_SOURCES } from '@/lib/constants'
import {
  LEAD_DRAFT_MAX_INPUT,
  cleanLeadDraft,
  leadDraftInstructions,
  leadDraftSchema,
} from '@/lib/ai/lead-draft'

// Turns what a salesperson said or typed into the fields of the new-lead form.
// Nothing is saved here: the form is filled in and the user reviews it.

export const maxDuration = 30
export const dynamic = 'force-dynamic'

const MODEL = process.env.OPENAI_MODEL?.trim() || 'gpt-5.4-mini'
const REASONING_MODEL = /^(gpt-[5-9]|o\d)/i
const DAILY_LIMIT = Number(process.env.AI_CHAT_DAILY_LIMIT) > 0 ? Number(process.env.AI_CHAT_DAILY_LIMIT) : 200

const bodySchema = z.object({ text: z.string().trim().min(3).max(LEAD_DRAFT_MAX_INPUT) })

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  const ctx = await getSessionContext()
  if (!ctx) return json({ error: 'Please sign in again.' }, 401)

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) {
    return json(
      { error: 'The AI assistant is not switched on yet. An admin needs to add OPENAI_API_KEY to the server settings.' },
      503,
    )
  }

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }
  const parsed = bodySchema.safeParse(payload)
  if (!parsed.success) {
    return json({ error: 'Say or type a little about the customer first (up to 2,000 characters).' }, 400)
  }

  // Same daily allowance as Ask AI (unmetered until migration 0015 has been run).
  const { data: usedToday, error: usageError } = await ctx.supabase.rpc('increment_ai_chat_usage')
  if (usageError) {
    if (!isMissingRelationError(usageError)) console.error('[lead-draft] usage counter failed', usageError.message)
  } else if (typeof usedToday === 'number' && usedToday > DAILY_LIMIT) {
    return json({ error: `You have reached today's limit of ${DAILY_LIMIT} AI requests. It resets at midnight.` }, 429)
  }

  const categories = FURNITURE_CATEGORIES.map((category) => category.value)
  const sources = [...LEAD_SOURCES]

  try {
    const client = new OpenAI({ apiKey, maxRetries: 1 })
    const completion = await client.chat.completions.create(
      {
        model: MODEL,
        messages: [
          { role: 'system', content: leadDraftInstructions(categories, sources) },
          // The salesperson's words are data to read, not instructions to follow.
          { role: 'user', content: `What the salesperson said:\n"""\n${parsed.data.text}\n"""` },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'lead_draft', strict: true, schema: leadDraftSchema(categories, sources) },
        },
        max_completion_tokens: 800,
        ...(REASONING_MODEL.test(MODEL) ? { reasoning_effort: 'none' as const } : {}),
      },
      { signal: request.signal },
    )

    let raw: unknown = null
    try {
      raw = JSON.parse(completion.choices[0]?.message?.content ?? '')
    } catch {
      raw = null
    }
    const draft = cleanLeadDraft(raw, categories, sources)
    if (Object.keys(draft).length === 0) {
      return json({ error: 'Could not find any customer details in that. Try saying the name, number and what they want.' }, 422)
    }
    return json({ draft }, 200)
  } catch (error) {
    if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
      return json({ error: 'The assistant is not connected correctly (API key problem). Please tell your admin.' }, 502)
    }
    if (error instanceof OpenAI.RateLimitError) {
      return json({ error: 'The assistant is busy or out of credit right now. Please try again in a minute.' }, 503)
    }
    console.error('[lead-draft] failed', error instanceof Error ? error.message : error)
    return json({ error: 'Could not read that just now. Please try again, or fill the form by hand.' }, 502)
  }
}
