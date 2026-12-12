import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { ASSISTANT_INSTRUCTIONS, buildSessionContext } from '@/lib/ai/system-prompt'
import { ASSISTANT_TOOL_DEFINITIONS, runAssistantTool, toolLabel } from '@/lib/ai/tools'
import { getSessionContext, isMissingRelationError } from '@/lib/server/context'
import { todayIST } from '@/lib/utils/dates'

// The assistant may make several tool round-trips before it answers.
export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MODEL = process.env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-5'
const MAX_OUTPUT_TOKENS = 16_000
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
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return 'The assistant is not connected correctly (API key problem). Please tell your admin.'
  }
  if (error instanceof Anthropic.RateLimitError) {
    return 'The assistant is busy right now. Please try again in a minute.'
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return 'Could not reach the assistant. Check the internet connection and try again.'
  }
  if (error instanceof Anthropic.APIError && typeof error.status === 'number' && error.status >= 500) {
    return 'The assistant is temporarily unavailable. Please try again shortly.'
  }
  return 'Something went wrong while answering. Please try again.'
}

export async function POST(request: Request) {
  // ── Who is asking ──────────────────────────────────────────────────────────
  const ctx = await getSessionContext()
  if (!ctx) return json({ error: 'Please sign in again.' }, 401)

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    return json(
      { error: 'The AI assistant is not switched on yet. An admin needs to add ANTHROPIC_API_KEY to the server settings.' },
      503,
    )
  }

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
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY.trim() })
  const system: Anthropic.TextBlockParam[] = [
    { type: 'text', text: ASSISTANT_INSTRUCTIONS },
    { type: 'text', text: buildSessionContext(ctx.profile, todayIST()) },
  ]
  const messages: Anthropic.MessageParam[] = history.map((message) => ({
    role: message.role,
    content: message.content,
  }))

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

      const usage = { input: 0, output: 0, cacheRead: 0, rounds: 0, tools: [] as string[] }
      let wroteText = false

      try {
        let unparseableRetries = 0

        for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
          let roundText = false
          const stream = client.messages.stream(
            {
              model: MODEL,
              max_tokens: MAX_OUTPUT_TOKENS,
              // Thinking is always on for this model; effort trades depth for speed.
              // Lookups are simple, and staff are waiting on a phone — keep it quick.
              output_config: { effort: 'low' },
              // Cache the growing prefix so each tool round re-reads it cheaply.
              cache_control: { type: 'ephemeral' },
              system,
              tools: ASSISTANT_TOOL_DEFINITIONS,
              messages,
            },
            { signal: abort.signal },
          )

          stream.on('text', (delta) => {
            if (!roundText && wroteText) send({ type: 'text', delta: '\n\n' })
            roundText = true
            wroteText = true
            send({ type: 'text', delta })
          })

          let message: Anthropic.Message
          try {
            message = await stream.finalMessage()
            unparseableRetries = 0
          } catch (error) {
            if (abort.signal.aborted) return
            // API errors are final. Anything else is a dropped connection or a tool input
            // that could not be parsed; re-issue the round, but only if nothing was shown yet.
            if (error instanceof Anthropic.APIError || roundText || unparseableRetries++ >= 2) throw error
            round -= 1
            continue
          }

          usage.rounds += 1
          usage.input += message.usage.input_tokens
          usage.output += message.usage.output_tokens
          usage.cacheRead += message.usage.cache_read_input_tokens ?? 0

          if (message.stop_reason === 'refusal') {
            if (!roundText) send({ type: 'text', delta: 'Sorry, I cannot help with that request.' })
            break
          }
          if (message.stop_reason === 'max_tokens') {
            // Never run tools from a truncated turn — their input may be cut off.
            send({ type: 'text', delta: '\n\n(The answer was cut short. Ask me to continue, or ask a narrower question.)' })
            break
          }
          if (message.stop_reason === 'pause_turn') {
            messages.push({ role: 'assistant', content: message.content })
            continue
          }

          const toolUses = message.content.filter(
            (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use',
          )
          if (message.stop_reason !== 'tool_use' || toolUses.length === 0) break

          if (round === MAX_TOOL_ROUNDS) {
            send({ type: 'text', delta: 'That needed more lookups than I can do in one go. Please ask a narrower question.' })
            break
          }

          messages.push({ role: 'assistant', content: message.content })

          send({ type: 'status', label: toolLabel(toolUses[0].name) })
          const outcomes = await Promise.all(
            toolUses.map((toolUse) => runAssistantTool(ctx, toolUse.name, toolUse.input)),
          )
          usage.tools.push(...toolUses.map((toolUse) => toolUse.name))

          // All results for one assistant turn go back together in a single user message.
          messages.push({
            role: 'user',
            content: toolUses.map(
              (toolUse, index): Anthropic.ToolResultBlockParam => ({
                type: 'tool_result',
                tool_use_id: toolUse.id,
                content: outcomes[index].content,
                is_error: outcomes[index].isError || undefined,
              }),
            ),
          })
        }

        send({ type: 'done' })
      } catch (error) {
        if (!abort.signal.aborted) {
          console.error('[assistant] request failed', error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error)
          send({ type: 'error', message: describeError(error) })
        }
      } finally {
        // Token counts and tool names only — never message content.
        console.info('[assistant] usage', JSON.stringify({ role: ctx.profile.role, model: MODEL, ...usage }))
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
