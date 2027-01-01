import { beginThreadLoading, endThreadLoading } from '../thread/store'

/**
 * Lightweight client for the Google Apps Script Web App backend.
 * Reads endpoint from localStorage override or build-time VITE_GAS_URL; never embeds live deployment URLs or tokens in source.
 */
export const STAGE = import.meta.env.VITE_BACKEND === 'stage'
export const PRIVATE = STAGE || import.meta.env.VITE_BACKEND === 'private'
export const DEFAULT_GAS_URL = (import.meta.env.VITE_GAS_URL ?? '').trim()

const KEY_TOKEN = 'life.gas_token'
const KEY_URL = 'life.gas_url'

const TIMEOUT_DEFAULT_MS = 25_000
const TIMEOUT_HEAVY_MS = 60_000
const HEAVY_ACTIONS = new Set(['drive_upload', 'drive_rebuild_index', 'sync_ring', 'backup_snapshot', 'ask', 'ai_capture'])
const LOADING_ACTIONS = new Set([
  'insert',
  'update',
  'remove',
  'sync_ring',
  'sync_tasks',
  'drive_tree',
  'drive_folder',
  'drive_upload',
  'drive_create_doc',
  'drive_move',
  'drive_rebuild_index',
  'backup_snapshot',
])

export type GasUrlCheck = { ok: boolean; url: string; warning?: string; error?: string }

/** Centralized HTTPS endpoint validation so API tokens are never sent over plaintext HTTP or malformed URLs. */
export function validateGasUrl(raw: string): GasUrlCheck {
  const u = raw.trim()
  if (!u) return { ok: false, url: '', error: 'Enter your Google Apps Script Web App URL.' }
  let parsed: URL
  try {
    parsed = new URL(u)
  } catch {
    return { ok: false, url: u, error: 'Enter a valid https:// Web App URL.' }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, url: u, error: 'Web App URL must use https:// so your API token stays encrypted.' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, url: u, error: 'Web App URL must not include embedded credentials.' }
  }
  const host = parsed.hostname.toLowerCase()
  if (host !== 'script.google.com' && host !== 'script.googleusercontent.com') {
    return {
      ok: true,
      url: u,
      warning: 'URL host is not script.google.com — double-check your Apps Script deployment URL.',
    }
  }
  if (host === 'script.google.com' && !/^\/macros\/s\/[^/]+\/exec\/?$/i.test(parsed.pathname)) {
    return {
      ok: true,
      url: u,
      warning: 'Expected an Apps Script Web App URL ending in /exec.',
    }
  }
  return { ok: true, url: u }
}

function readLS(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

export function getGasUrl(): string {
  const custom = readLS(KEY_URL).trim()
  return custom || DEFAULT_GAS_URL
}

export function getGasToken(): string {
  return readLS(KEY_TOKEN).trim()
}

export function isConfigured(): boolean {
  return PRIVATE || Boolean(getGasUrl() && getGasToken())
}

export function saveGasConfig(token: string, customUrl?: string): void {
  const t = token.trim()
  const u = (customUrl ?? '').trim()
  if (u) {
    const check = validateGasUrl(u)
    if (!check.ok) throw new Error(check.error || 'Invalid Web App URL.')
  }
  try {
    if (t) localStorage.setItem(KEY_TOKEN, t)
    if (!u || u === DEFAULT_GAS_URL) localStorage.removeItem(KEY_URL)
    else localStorage.setItem(KEY_URL, u)
  } catch {
    throw new Error('Could not save device configuration to browser storage.')
  }
}

export function clearGasConfig(): void {
  try {
    localStorage.removeItem(KEY_TOKEN)
    localStorage.removeItem(KEY_URL)
  } catch {
    /* ignore */
  }
}

export async function gasCallWith<T = Record<string, unknown>>(
  url: string,
  token: string,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const rawTarget = url.trim() || DEFAULT_GAS_URL
  const cleanToken = token.trim()
  if (!rawTarget || !cleanToken) {
    throw new Error('Device is not connected. Enter your Web App URL and API token to connect.')
  }
  const check = validateGasUrl(rawTarget)
  if (!check.ok) {
    throw new Error(check.error || 'Invalid Web App URL.')
  }
  const timeoutMs = HEAVY_ACTIONS.has(action) ? TIMEOUT_HEAVY_MS : TIMEOUT_DEFAULT_MS
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const trackLoading = LOADING_ACTIONS.has(action)
  let succeeded = false
  if (trackLoading) beginThreadLoading()
  let res: Response
  let text: string
  try {
    res = await fetch(check.url, {
      method: 'POST',
      redirect: 'follow',
      signal: controller.signal,
      // text/plain avoids CORS preflight OPTIONS requests, which Apps Script does not handle.
      // Token is strictly sent in POST JSON body, never in query string.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: cleanToken, action, ...payload }),
    })
    text = await res.text()
  } catch (err) {
    if (trackLoading) endThreadLoading(false)
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out — please retry.')
    }
    throw err
  } finally {
    window.clearTimeout(timer)
  }
  let data: Record<string, unknown>
  try {
    data = JSON.parse(text) as Record<string, unknown>
  } catch {
    if (trackLoading) endThreadLoading(false)
    throw new Error(res.ok ? 'Apps Script returned an unexpected response (not JSON).' : `HTTP ${res.status}`)
  }
  if (!res.ok || data?.ok === false) {
    if (trackLoading) endThreadLoading(false)
    throw new Error(typeof data?.error === 'string' && data.error ? data.error : `HTTP ${res.status}`)
  }
  succeeded = true
  if (trackLoading) endThreadLoading(succeeded)
  return data as T
}

export async function gasCall<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  if (PRIVATE) {
    const response = await fetch(import.meta.env.BASE_URL + 'api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Ariadne': '1' },
      body: JSON.stringify({ ...payload, action }),
      signal: AbortSignal.timeout(60000),
    })
    if (response.status === 401) throw Error('Unauthorized')
    const result = await response.json()
    if (!response.ok || !result.ok) throw Error(result.error || 'Request failed')
    return result as T
  }
  return gasCallWith<T>(getGasUrl(), getGasToken(), action, payload)
}
