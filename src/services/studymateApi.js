import { supabase } from '../supabaseClient'

export const STUDYMATE_CHAT_URL = `${String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')}/functions/v1/studymate-chat`

const memorySessionStore = new Map()

function generateFallbackUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function safeReadStorage(key) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return memorySessionStore.get(key) ?? null
  }
}

function safeWriteStorage(key, value) {
  memorySessionStore.set(key, value)
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage restrictions in embedded/sandboxed webviews
  }
}

function getSessionStorageKey(toolKey, userId) {
  return `studymate:${userId || 'anon'}:${toolKey}:sessionId`
}

export function getOrCreateToolSessionId(toolKey, userId) {
  const storageKey = getSessionStorageKey(toolKey, userId)
  const existing = safeReadStorage(storageKey)
  if (existing) return existing

  const nextId = generateFallbackUuid()
  safeWriteStorage(storageKey, nextId)
  return nextId
}

export function resetToolSessionId(toolKey, userId) {
  const storageKey = getSessionStorageKey(toolKey, userId)
  const nextId = generateFallbackUuid()
  safeWriteStorage(storageKey, nextId)
  return nextId
}

export function extractAgentReply(payload) {
  if (payload == null) return ''
  if (typeof payload === 'string') return payload

  const candidate = payload.output ?? payload.text ?? payload.message
  if (typeof candidate === 'string') return candidate
  if (candidate && typeof candidate === 'object' && candidate.type === 'text') {
    return String(candidate.text ?? '')
  }

  if (Array.isArray(payload) && payload.length > 0) {
    return extractAgentReply(payload[0])
  }

  return JSON.stringify(payload, null, 2)
}

export async function sendStudyMateMessage({ chatInput, sessionId }) {
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession()

  if (sessionError || !session?.access_token) {
    throw new Error('Your Supabase session has expired. Please log in again.')
  }

  const response = await fetch(STUDYMATE_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain',
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({
      action: 'sendMessage',
      sessionId,
      chatInput,
    }),
  })

  const rawText = await response.text()
  let parsed = null
  try {
    parsed = rawText ? JSON.parse(rawText) : null
  } catch {
    // Non-JSON upstream error or plain text payload
  }

  if (!response.ok) {
    const errMsg =
      parsed?.error ||
      parsed?.message ||
      rawText ||
      `Request failed with status ${response.status}`
    throw new Error(errMsg)
  }

  const reply = extractAgentReply(parsed ?? rawText).trim()
  if (!reply) {
    throw new Error('The AI assistant returned an empty response. Please try again.')
  }

  return reply
}
