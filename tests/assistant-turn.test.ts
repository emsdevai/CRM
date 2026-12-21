import assert from 'node:assert/strict'
import { test } from 'node:test'
import type OpenAI from 'openai'
import { runAssistantTurn } from '../src/lib/ai/openai-chat'

// A fake client that replays the chunks Gemini sends: a whole tool call in one chunk, with no `index`.
function fakeClient(rounds: unknown[][]) {
  const requests: any[] = []
  let call = 0
  const client = {
    chat: {
      completions: {
        create: async (body: any) => {
          requests.push(structuredClone(body))
          const chunks = rounds[call++]
          return (async function* () {
            for (const c of chunks) yield c
          })()
        },
      },
    },
  } as unknown as OpenAI
  return { client, requests }
}

const tools = [{ name: 'list_invoices', description: 'List invoices', parameters: { type: 'object', properties: {} } }]

test('a tool call that arrives whole, without an index, is run and answered', async () => {
  const signature = { google: { thought_signature: 'abc' } }
  const { client, requests } = fakeClient([
    [
      { choices: [{ delta: { role: 'assistant', tool_calls: [{ id: 'call_1', type: 'function', extra_content: signature, function: { name: 'list_invoices', arguments: '{"payment_status":"pending"}' } }] }, index: 0 }] },
      { choices: [{ delta: { role: 'assistant' }, finish_reason: 'stop', index: 0 }] },
    ],
    [
      { choices: [{ delta: { content: 'You have 2 pending invoices.' }, index: 0 }] },
      { choices: [{ delta: {}, finish_reason: 'stop', index: 0 }] },
    ],
  ])
  let text = ''
  const seen: string[] = []
  const usage = await runAssistantTurn({
    client, model: 'gemini-2.5-flash', system: 'sys', history: [{ role: 'user', content: 'pending payments?' }],
    tools, runTool: async (name, input) => { seen.push(name, JSON.stringify(input)); return { content: '[]', isError: false } },
    onText: (d) => { text += d }, maxToolRounds: 4, maxOutputTokens: 100,
  })
  assert.deepEqual(seen, ['list_invoices', '{"payment_status":"pending"}'])
  assert.equal(text, 'You have 2 pending invoices.')
  assert.equal(usage.rounds, 2)
  // The second request carries the call back, with the provider's signature unchanged.
  const replayed = requests[1].messages.find((m: any) => m.role === 'assistant').tool_calls[0]
  assert.deepEqual(replayed.extra_content, signature)
})
