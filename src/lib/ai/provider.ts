import OpenAI from 'openai'

// Which AI service the assistant talks to. Google Gemini (free tier) is preferred when
// GEMINI_API_KEY is set, then Groq (GROQ_API_KEY), then OpenAI (OPENAI_API_KEY). Both speak the same Chat Completions API, so the
// rest of the code does not change. Returns null when neither key is set.
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/'
const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash'
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'
const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-20b'
const OPENAI_DEFAULT_MODEL = 'gpt-5.4-mini'

export interface AiProvider {
  client: OpenAI
  model: string
  name: 'gemini' | 'groq' | 'openai'
}

export function aiProvider(): AiProvider | null {
  const geminiKey = process.env.GEMINI_API_KEY?.trim()
  if (geminiKey) {
    return {
      client: new OpenAI({ apiKey: geminiKey, baseURL: GEMINI_BASE_URL, maxRetries: 1 }),
      model: process.env.AI_MODEL?.trim() || GEMINI_DEFAULT_MODEL,
      name: 'gemini',
    }
  }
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
  'The AI assistant is not switched on yet. An admin needs to add GEMINI_API_KEY (or GROQ_API_KEY / OPENAI_API_KEY) to the server settings.'
