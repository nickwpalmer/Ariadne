import { gasCall } from './gas'
import { getState, setState, toast } from './store'

/**
 * Offline-safe FIFO write queue for optimistic mutations.
 * Keeps taps snappy even during Apps Script cold starts or campus Wi-Fi drops,
 * retrying with bounded backoff and quarantining permanent failures instead of dropping data silently.
 */
const QUEUE_KEY = 'life_v3_queue'
const FAILED_QUEUE_KEY = 'life_v3_failed_queue'
export const MAX_QUEUE_TRIES = 6

export type QueuedWrite = {
  id: string
  action: string
  payload: Record<string, unknown>
  created_at: string
  tries: number
  next_retry_at?: number
}

export type FailedWrite = QueuedWrite & {
  error: string
  failed_at: string
}

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

function writeList(key: string, items: unknown[]): void {
  try {
    if (items.length) localStorage.setItem(key, JSON.stringify(items))
    else localStorage.removeItem(key)
  } catch {
    /* private mode */
  }
}

function readQueue(): QueuedWrite[] {
  return readList<QueuedWrite>(QUEUE_KEY)
}

export function getFailedWrites(): FailedWrite[] {
  return readList<FailedWrite>(FAILED_QUEUE_KEY)
}

function saveFailedWrites(items: FailedWrite[]): void {
  writeList(FAILED_QUEUE_KEY, items)
  setState({ failedWrites: items })
}

function saveQueue(items: QueuedWrite[]): void {
  writeList(QUEUE_KEY, items)
  syncStatus(items.length)
}

function syncStatus(len = readQueue().length, busy = false, hadError = false) {
  const failedCount = getFailedWrites().length
  setState({
    pendingWrites: len,
    writeStatus: len > 0 ? 'queued' : busy ? 'saving' : hadError || failedCount > 0 ? 'error' : 'idle',
  })
}

export const queueCount = () => readQueue().length

/** Backoff delay in ms for retry attempt n (capped at 5 minutes). */
export function retryBackoffMs(tries: number): number {
  return Math.min(300_000, 2000 * Math.pow(2, Math.max(0, tries - 1)))
}

/** Transient transport/lock/throttle errors that should queue instead of rolling back UI. */
export function isTransientError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const msg = String((err as Error)?.message ?? err ?? '')
  const name = String((err as Error)?.name ?? '')
  if (/unauthorized|unknown action|unknown table|required|not found|HTTP 40[0134]/i.test(msg)) return false
  if (
    name === 'AbortError' ||
    /\b429\b|too many times|\block\b|\bbusy\b|maximum execution|abort|timeout|timed out|network|failed to fetch|load failed|unexpected response|HTTP 5\d\d|offline/i.test(
      msg,
    )
  ) {
    return true
  }
  return err instanceof TypeError
}

export type SendOutcome<T = Record<string, unknown>> = {
  queued: boolean
  data?: T
}

function quarantineFailed(item: QueuedWrite, err: unknown): void {
  const errorMsg = String((err as Error)?.message ?? err ?? 'Unknown error')
  const failed = getFailedWrites()
  const entry: FailedWrite = {
    ...item,
    error: errorMsg,
    failed_at: new Date().toISOString(),
  }
  saveFailedWrites([...failed.slice(-49), entry])
  toast(`A queued change couldn’t sync (${errorMsg}). Re-syncing latest data.`, 'error')
  import('./db').then((m) => m.bootstrap(true).catch(() => {})).catch(() => {})
}

export async function enqueueOrSend<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<SendOutcome<T>> {
  if (getState().demo) return { queued: false, data: { ok: true } as unknown as T }

  const pushQueue = () => {
    const q = readQueue()
    q.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      action,
      payload,
      created_at: new Date().toISOString(),
      tries: 0,
    })
    saveQueue(q)
    return { queued: true }
  }

  if (!navigator.onLine) return pushQueue()

  // Preserve causal order if older writes are queued ahead of us.
  const existing = readQueue()
  if (existing.length > 0) {
    await flushQueue(true)
    if (readQueue().length > 0) return pushQueue()
  }

  syncStatus(readQueue().length, true)
  try {
    const data = await gasCall<T>(action, payload)
    syncStatus(readQueue().length, false)
    return { queued: false, data }
  } catch (err) {
    if (isTransientError(err)) return pushQueue()
    syncStatus(readQueue().length, false, true)
    throw err
  }
}

let flushing = false
let installed = false

/** Return the set of logical table names that currently have pending queued writes. */
export function getQueuedTables(): Set<string> {
  const out = new Set<string>()
  for (const item of readQueue()) {
    const tbl = item.payload?.table
    if (typeof tbl === 'string' && tbl) out.add(tbl)
    if (item.action === 'upsert_checkin') out.add('checkins')
    if (item.action === 'upsert_review') out.add('reviews')
  }
  return out
}

export async function flushQueue(force = false): Promise<number> {
  if (flushing || getState().demo || !navigator.onLine) return 0
  const initial = readQueue()
  if (!initial.length) {
    syncStatus(0, false)
    return 0
  }
  if (!force && initial[0].next_retry_at && Date.now() < initial[0].next_retry_at) {
    syncStatus(initial.length, false)
    return 0
  }
  flushing = true
  syncStatus(initial.length, true)
  let sent = 0
  try {
    while (navigator.onLine) {
      const cur = readQueue()
      if (!cur.length) break
      const head = cur[0]
      if (!force && head.next_retry_at && Date.now() < head.next_retry_at) break
      try {
        await gasCall(head.action, head.payload)
        const latest = readQueue()
        const next = latest.filter((x) => x.id !== head.id)
        sent++
        saveQueue(next)
      } catch (err) {
        const nextTries = head.tries + 1
        const latest = readQueue()
        if (isTransientError(err) && nextTries < MAX_QUEUE_TRIES) {
          const updated = latest.map((x) =>
            x.id === head.id
              ? { ...x, tries: nextTries, next_retry_at: Date.now() + retryBackoffMs(nextTries) }
              : x,
          )
          saveQueue(updated)
          break
        }
        // Quarantine poisoned or retry-exhausted item so the user can inspect/retry and queue doesn't wedge.
        const remaining = latest.filter((x) => x.id !== head.id)
        saveQueue(remaining)
        quarantineFailed({ ...head, tries: nextTries }, err)
      }
    }
  } finally {
    flushing = false
    syncStatus(readQueue().length, false)
  }
  return sent
}

export async function retryFailedWrite(id: string): Promise<number> {
  const failed = getFailedWrites()
  const hit = failed.find((x) => x.id === id)
  if (!hit) return 0
  saveFailedWrites(failed.filter((x) => x.id !== id))
  const q = readQueue()
  q.push({
    id: hit.id,
    action: hit.action,
    payload: hit.payload,
    created_at: hit.created_at,
    tries: 0,
  })
  saveQueue(q)
  return flushQueue(true)
}

export function clearFailedWrites(): void {
  saveFailedWrites([])
  syncStatus(readQueue().length, false)
}

export function clearQueue(): void {
  saveQueue([])
}

export function installQueueFlush(): void {
  if (installed) return
  installed = true
  setState({ failedWrites: getFailedWrites() })
  syncStatus(readQueue().length, false)
  addEventListener('online', () => { flushQueue(true).catch(() => {}) })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') flushQueue().catch(() => {})
  })
  setInterval(() => {
    if (navigator.onLine && readQueue().length > 0) flushQueue().catch(() => {})
  }, 45_000)
}
