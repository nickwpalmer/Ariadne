/**
 * Lightweight client for the Google Apps Script Web App backend.
 * Reads token and URL dynamically from localStorage; never caches secrets or embeds credentials in source.
 */
export const DEFAULT_GAS_URL =
  'https://script.google.com/macros/s/AKfycby6JXn5Na6R7kzUXRPEctmtPmlfNuF9FnoU1CuURgR8Lv1jeL3TiS1KDMwjVrnGYHlW7g/exec'

const KEY_TOKEN = 'life.gas_token'
const KEY_URL = 'life.gas_url'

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
  return Boolean(getGasUrl() && getGasToken())
}

export function saveGasConfig(token: string, customUrl?: string): void {
  const t = token.trim()
  const u = (customUrl ?? '').trim()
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
  const target = url.trim() || DEFAULT_GAS_URL
  const cleanToken = token.trim()
  if (!target || !cleanToken) {
    throw new Error('Device is not connected. Enter your API token to connect.')
  }
  const res = await fetch(target, {
    method: 'POST',
    redirect: 'follow',
    // text/plain avoids CORS preflight OPTIONS requests, which Apps Script does not handle.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token: cleanToken, action, ...payload }),
  })
  const text = await res.text()
  let data: Record<string, unknown>
  try {
    data = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error(res.ok ? 'Apps Script returned an unexpected response (not JSON).' : `HTTP ${res.status}`)
  }
  if (!res.ok || data?.ok === false) {
    throw new Error(typeof data?.error === 'string' && data.error ? data.error : `HTTP ${res.status}`)
  }
  return data as T
}

export async function gasCall<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  return gasCallWith<T>(getGasUrl(), getGasToken(), action, payload)
}
