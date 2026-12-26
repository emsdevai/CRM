import OpenAI from 'openai'
import { aiProvider, NOT_SWITCHED_ON } from '@/lib/ai/provider'
import { z } from 'zod'
import { ASSISTANT_INSTRUCTIONS, buildSessionContext } from '@/lib/ai/system-prompt'
import { runAssistantTurn, type AssistantTurnUsage } from '@/lib/ai/openai-chat'
import { cleanReplyLanguage } from '@/lib/ai/reply-language'
import { assistantTools, runAssistantTool, toolLabel } from '@/lib/ai/tools'
import { getSessionContext, isMissingRelationError } from '@/lib/server/context'
import { getCurrentAccess, NO_TAB_ACCESS } from '@/lib/server/access'
import { getLists } from '@/lib/server/lists'
import { todayIST } from '@/lib/utils/dates'

// The assistant may make several tool round-trips before it answers.
export const maxDuration = 60
export const dynamic = 'force-dynamic'

// A small, fast model: the questions are lookups, and staff are waiting on a phone.
// AI_MODEL / OPENAI_REASONING_EFFORT override these without a code change.
// Reasoning stays off by default: the Chat Completions API only accepts function
// tools with reasoning_effort "none" on current models (checked against the API).
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high'] as const
const REASONING_EFFORT =
  EFFORTS.find((effort) => effort === process.env.OPENAI_REASONING_EFFORT?.trim().toLowerCase()) ?? 'none'
const MAX_OUTPUT_TOKENS = 4000
const MAX_TOOL_ROUNDS = 8
const MAX_HISTORY_MESSAGES = 16
const DAILY_MESSAGE_LIMIT = Number(process.env.AI_CHAT_DAILY_LIMIT) > 0 ? Number(process.env.AI_CHAT_DAILY_LIMIT) : 200

const bodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(4000),
      }),
    )
    .min(1)
    .max(60),
  /** The language chosen in the panel; empty = the language of the question. */
  replyLanguage: z.string().max(200).nullish(),
})

/** Events sent to the browser, one JSON object per line. */
type ChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'status'; label: string }
  | { type: 'error'; message: string }
  | { type: 'done' }

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function describeError(error: unknown): string {
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return 'The assistant is not connected correctly (API key problem). Please tell your admin.'
  }
  if (error instanceof OpenAI.RateLimitError) {
    // Covers both "too many requests" and "the account is out of credit".
    return 'The assistant is busy or out of credit right now. Please try again in a minute, or tell your admin.'
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return 'Could not reach the assistant. Check the internet connection and try again.'
  }
  if (error instanceof OpenAI.APIError && typeof error.status === 'number' && error.status >= 500) {
    return 'The assistant is temporarily unavailable. Please try again shortly.'
  }
  return 'Something went wrong while answering. Please try again.'
}

export async function POST(request: Request) {
  // ── Who is asking ──────────────────────────────────────────────────────────
  const ctx = await getSessionContext()
  if (!ctx) return json({ error: 'Please sign in again.' }, 401)

  const current = await getCurrentAccess()
  if (!current) return json({ error: NO_TAB_ACCESS }, 403)

  const provider = aiProvider()
  if (!provider) return json({ error: NOT_SWITCHED_ON }, 503)

  // ── What they sent ─────────────────────────────────────────────────────────
  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }
  const parsed = bodySchema.safeParse(payload)
  if (!parsed.success) {
    const tooLong = parsed.error.issues.some((issue) => issue.code === 'too_big')
    return json({ error: tooLong ? 'That message is too long. Please shorten it.' : 'Invalid request.' }, 400)
  }

  // Recent history only, and it must start with a user turn and end with one.
  let history = parsed.data.messages.slice(-MAX_HISTORY_MESSAGES)
  while (history.length > 0 && history[0].role !== 'user') history = history.slice(1)
  if (history.length === 0 || history[history.length - 1].role !== 'user') {
    return json({ error: 'Invalid request.' }, 400)
  }

  // ── Daily allowance (cost guard) ───────────────────────────────────────────
  const { data: usedToday, error: usageError } = await ctx.supabase.rpc('increment_ai_chat_usage')
  if (usageError) {
    // Before migration 0015 the counter does not exist; chatting still works, just unmetered.
    if (!isMissingRelationError(usageError)) console.error('[assistant] usage counter failed', usageError.message)
  } else if (typeof usedToday === 'number' && usedToday > DAILY_MESSAGE_LIMIT) {
    return json(
      { error: `You have reached today's limit of ${DAILY_MESSAGE_LIMIT} questions. It resets at midnight.` },
      429,
    )
  }

  // ── Stream the answer ──────────────────────────────────────────────────────
  const system = `${ASSISTANT_INSTRUCTIONS}\n\n${buildSessionContext({
    profile: ctx.profile,
    access: current.access,
    lists: await getLists(),
    replyLanguage: cleanReplyLanguage(parsed.data.replyLanguage),
    today: todayIST(),
  })}`

  const encoder = new TextEncoder()
  const abort = new AbortController()
  request.signal.addEventListener('abort', () => abort.abort(), { once: true })

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const send = (event: ChatEvent) => {
        if (closed || abort.signal.aborted) return
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        } catch {
          closed = true // the browser went away
        }
      }

      let usage: AssistantTurnUsage | null = null

      try {
        usage = await runAssistantTurn({
          client: provider.client,
          model: provider.model,
          reasoningEffort: REASONING_EFFORT,
          system,
          history,
          tools: assistantTools(current.access),
          // Tools read through the caller's own session, so row-level security applies.
          runTool: (name, input) => runAssistantTool(ctx, name, input),
          onText: (delta) => send({ type: 'text', delta }),
          onToolRound: (name) => send({ type: 'status', label: toolLabel(name) }),
          signal: abort.signal,
          maxToolRounds: MAX_TOOL_ROUNDS,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        })
        send({ type: 'done' })
      } catch (error) {
        if (!abort.signal.aborted) {
          console.error(
            '[assistant] request failed',
            error instanceof OpenAI.APIError ? `${error.status} ${error.message}` : error,
          )
          send({ type: 'error', message: describeError(error) })
        }
      } finally {
        // Token counts and tool names only — never message content.
        console.info('[assistant] usage', JSON.stringify({ role: ctx.profile.role, model: provider.model, ...(usage ?? {}) }))
        if (!closed) {
          try {
            controller.close()
          } catch {
            /* already closed */
          }
        }
      }
    },
    cancel() {
      abort.abort()
    },
  })

  return new Response(body, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
