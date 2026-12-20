import OpenAI from 'openai'

// Which AI service the assistant talks to. Groq is preferred when GROQ_API_KEY is set;
// otherwise OPENAI_API_KEY is used. Both speak the same Chat Completions API, so the
// rest of the code does not change. Returns null when neither key is set.
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'
const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-20b'
const OPENAI_DEFAULT_MODEL = 'gpt-5.4-mini'

export interface AiProvider {
  client: OpenAI
  model: string
  name: 'groq' | 'openai'
}

export function aiProvider(): AiProvider | null {
  const groqKey = process.env.GROQ_API_KEY?.trim()
  if (groqKey) {
    return {
      client: new OpenAI({ apiKey: groqKey, baseURL: GROQ_BASE_URL, maxRetries: 1 }),
      model: process.env.AI_MODEL?.trim() || GROQ_DEFAULT_MODEL,
      name: 'groq',
    }
  }
  const openaiKey = process.env.OPENAI_API_KEY?.trim()
  if (openaiKey) {
    return {
      client: new OpenAI({ apiKey: openaiKey, maxRetries: 1 }),
      model: process.env.OPENAI_MODEL?.trim() || OPENAI_DEFAULT_MODEL,
      name: 'openai',
    }
  }
  return null
}

export const NOT_SWITCHED_ON =
  'The AI assistant is not switched on yet. An admin needs to add GROQ_API_KEY (or OPENAI_API_KEY) to the server settings.'
