// =============================================================================
// One assistant turn against the OpenAI Chat Completions API: stream the reply,
// run any tools the model asks for, feed the results back, repeat until it
// answers. Knows nothing about the CRM — tools are passed in — so it can be
// exercised on its own.
// =============================================================================

import type OpenAI from 'openai'

export interface AssistantTool {
  name: string
  description: string
  /** JSON Schema for the tool's arguments. */
  parameters: Record<string, unknown>
}

export interface ToolOutcome {
  content: string
  isError: boolean
}

export interface AssistantTurnUsage {
  input: number
  output: number
  cachedInput: number
  rounds: number
  tools: string[]
}

export interface AssistantTurnOptions {
  client: OpenAI
  model: string
  /** Sent only to models that reason (gpt-5…, gpt-6…, o-series). */
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high'
  system: string
  history: { role: 'user' | 'assistant'; content: string }[]
  tools: AssistantTool[]
  runTool: (name: string, input: unknown) => Promise<ToolOutcome>
  onText: (delta: string) => void
  /** Called once per tool round with the first tool's name, for a "looking up…" line. */
  onToolRound?: (toolName: string) => void
  signal?: AbortSignal
  maxToolRounds?: number
  maxOutputTokens?: number
}

const REASONING_MODEL = /^(gpt-[5-9]|o\d)/i

interface PendingToolCall {
  id: string
  name: string
  arguments: string
  /** Provider-specific metadata (Gemini's thought signature) that must be sent back unchanged. */
  extra?: unknown
}

export async function runAssistantTurn(options: AssistantTurnOptions): Promise<AssistantTurnUsage> {
  const {
    client,
    model,
    system,
    tools,
    runTool,
    onText,
    onToolRound,
    signal,
    maxToolRounds = 8,
    maxOutputTokens = 4000,
  } = options

  const usage: AssistantTurnUsage = { input: 0, output: 0, cachedInput: 0, rounds: 0, tools: [] }

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: 'system', content: system },
    ...options.history.map((message) => ({ role: message.role, content: message.content })),
  ]

  const toolParams: OpenAI.Chat.Completions.ChatCompletionTool[] = tools.map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  }))

  let wroteText = false

  for (let round = 0; round <= maxToolRounds; round++) {
    const stream = await client.chat.completions.create(
      {
        model,
        messages,
        tools: toolParams,
        stream: true,
        stream_options: { include_usage: true },
        max_completion_tokens: maxOutputTokens,
        ...(REASONING_MODEL.test(model) && options.reasoningEffort
          ? { reasoning_effort: options.reasoningEffort }
          : {}),
      },
      { signal },
    )

    let roundText = ''
    let finishReason: string | null = null
    const calls: PendingToolCall[] = []

    for await (const chunk of stream) {
      if (chunk.usage) {
        usage.input += chunk.usage.prompt_tokens ?? 0
        usage.output += chunk.usage.completion_tokens ?? 0
        usage.cachedInput += chunk.usage.prompt_tokens_details?.cached_tokens ?? 0
      }
      const choice = chunk.choices[0]
      if (!choice) continue

      const delta = choice.delta
      if (delta?.content) {
        // A blank line between what was said before a lookup and what comes after it.
        if (!roundText && wroteText) onText('\n\n')
        roundText += delta.content
        wroteText = true
        onText(delta.content)
      }
      for (const part of delta?.tool_calls ?? []) {
        // Some providers (Gemini) send a whole call in one chunk and leave out `index`,
        // so a chunk with a new id starts a new call.
        const index = part.index ?? (part.id || calls.length === 0 ? calls.length : calls.length - 1)
        const call = (calls[index] ??= { id: '', name: '', arguments: '' })
        if (part.id) call.id = part.id
        if (part.function?.name) call.name += part.function.name
        if (part.function?.arguments) call.arguments += part.function.arguments
        const extra = (part as { extra_content?: unknown }).extra_content
        if (extra) call.extra = extra
      }
      if (choice.finish_reason) finishReason = choice.finish_reason
    }

    usage.rounds += 1

    if (finishReason === 'content_filter') {
      if (!roundText) onText('Sorry, I cannot help with that request.')
      break
    }
    if (finishReason === 'length') {
      // Never run tools from a truncated turn — their arguments may be cut off.
      onText('\n\n(The answer was cut short. Ask me to continue, or ask a narrower question.)')
      break
    }

    const toolCalls = calls.filter((call) => call && call.id && call.name)
    if (toolCalls.length === 0) break

    if (round === maxToolRounds) {
      onText('That needed more lookups than I can do in one go. Please ask a narrower question.')
      break
    }

    messages.push({
      role: 'assistant',
      content: roundText || null,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: call.arguments || '{}' },
        ...(call.extra ? { extra_content: call.extra } : {}),
      })),
    })

    onToolRound?.(toolCalls[0].name)

    const outcomes = await Promise.all(
      toolCalls.map(async (call): Promise<ToolOutcome> => {
        let input: unknown
        try {
          input = call.arguments.trim() ? JSON.parse(call.arguments) : {}
        } catch {
          return { content: 'INVALID_JSON: the arguments were not valid JSON. Call the tool again.', isError: true }
        }
        return runTool(call.name, input)
      }),
    )
    usage.tools.push(...toolCalls.map((call) => call.name))

    // Every tool call gets exactly one result message, in order.
    toolCalls.forEach((call, index) => {
      messages.push({ role: 'tool', tool_call_id: call.id, content: outcomes[index].content })
    })
  }

  return usage
}
