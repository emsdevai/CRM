// The language the assistant answers in, chosen by the person in the Ask AI panel.
// Shared by the panel and the server; kept free of both so it can be tested.

export const REPLY_LANGUAGES = [
  { value: 'Hinglish: Hindi written in English letters', label: 'Hinglish' },
  { value: 'English', label: 'English' },
  { value: 'Hindi, written in Devanagari', label: 'हिन्दी (Hindi)' },
  { value: 'Marwari (Rajasthani), written in Devanagari', label: 'मारवाड़ी (Rajasthani)' },
  { value: 'Gujarati', label: 'ગુજરાતી (Gujarati)' },
  { value: 'Marathi', label: 'मराठी (Marathi)' },
  { value: 'Punjabi', label: 'ਪੰਜਾਬੀ (Punjabi)' },
  { value: 'Bengali', label: 'বাংলা (Bengali)' },
  { value: 'Tamil', label: 'தமிழ் (Tamil)' },
  { value: 'Telugu', label: 'తెలుగు (Telugu)' },
  { value: 'Urdu', label: 'اردو (Urdu)' },
] as const

export const REPLY_LANGUAGE_MAX = 60

/** A language name typed by a person. Only letters and a little punctuation, so it can
 *  never become an instruction of its own. Null: answer in the language of the question. */
export function cleanReplyLanguage(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.replace(/[^\p{L}\p{M}\s,:()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, REPLY_LANGUAGE_MAX).trim()
  return text || null
}

export function replyLanguageRule(language: string | null): string {
  if (!language) {
    return `# Reply language
The user has not chosen a language: reply in the language of their latest message. A message in English gets an English answer, even when it contains Indian names or earlier messages were in Hindi.`
  }
  const hinglish = /^hinglish/i.test(language)
    ? '\nHinglish is everyday spoken Hindi with the usual English business words, all in English letters, for example: "Order 981 ban gaya hai, delivery 5 January ko hai." Never use a Devanagari letter in a reply, also when the user\'s message is in Devanagari or in plain English.'
    : ''
  return `# Reply language
The user has chosen the language for your replies: "${language}". Write every reply in it, whatever language they write or speak in and whatever language earlier messages used. This overrides the Language section above. Keep names, numbers and links as they are. If "${language}" is not a language you know, reply in English.${hinglish}`
}
