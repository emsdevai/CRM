'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

/** Turns speech into text with the browser's own speech recognition. Works on phones
 *  and on computers in Chrome, Edge and Safari; Firefox does not have it. */

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: any) => void) | null
  onerror: ((event: any) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null
  const w = window as any
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const PROBLEMS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Click the lock or microphone sign next to the web address, allow it, and try again.',
  'service-not-allowed': 'The microphone is blocked. Click the lock or microphone sign next to the web address, allow it, and try again.',
  'audio-capture': 'No microphone was found. Connect one, or type instead.',
  network: 'Speaking needs an internet connection. Please try again, or type instead.',
  'language-not-supported': 'This browser cannot listen in that language. Choose another one.',
}

const noSubscription = () => () => {}

export function useSpeech({ lang, onText, onProblem }: {
  lang: string
  /** Each finished piece of speech. */
  onText: (text: string) => void
  onProblem: (message: string) => void
}) {
  const canListen = useSyncExternalStore(noSubscription, () => recognitionClass() !== null, () => false)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const current = useRef<Recognition | null>(null)
  const handlers = useRef({ onText, onProblem })
  useEffect(() => {
    handlers.current = { onText, onProblem }
  })

  // Leaving the screen switches the microphone off.
  useEffect(() => () => {
    const recognition = current.current
    current.current = null
    recognition?.abort()
  }, [])

  const start = useCallback(() => {
    const Recognizer = recognitionClass()
    if (!Recognizer || current.current) return
    const recognition = new Recognizer()
    recognition.lang = lang
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      if (current.current !== recognition) return
      let heard = ''
      let partial = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) heard += result[0].transcript
        else partial += result[0].transcript
      }
      if (heard.trim()) handlers.current.onText(heard.trim())
      setInterim(partial.trim())
    }
    recognition.onerror = (event) => {
      if (current.current !== recognition || event?.error === 'no-speech' || event?.error === 'aborted') return
      handlers.current.onProblem(PROBLEMS[event?.error] ?? 'Could not hear that. Please try again, or type instead.')
    }
    recognition.onend = () => {
      if (current.current !== recognition) return
      current.current = null
      setListening(false)
      setInterim('')
    }
    current.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      current.current = null
      setListening(false)
    }
  }, [lang])

  /** Stops listening; the last words still arrive through onText. */
  const stop = useCallback(() => current.current?.stop(), [])

  /** Stops at once and drops what was not finished, for when the text has been sent. */
  const cancel = useCallback(() => {
    const recognition = current.current
    current.current = null
    recognition?.abort()
    setListening(false)
    setInterim('')
  }, [])

  return { canListen, listening, interim, start, stop, cancel }
}
