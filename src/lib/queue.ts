import { gasCall } from './gas'
import { getState, setState } from './store'

/**
 * Offline-safe FIFO write queue for optimistic mutations.
 * Keeps taps snappy even during Apps Script cold starts or campus Wi-Fi drops,
 * retrying automatically when connectivity returns.
 */
const QUEUE_KEY = 'life_v3_queue'

export type QueuedWrite = {
  id: string
  action: string
  payload: Record<string, unknown>
  created_at: string
  tries: number
}

function readQueue(): QueuedWrite[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

function saveQueue(items: QueuedWrite[]): void {
  try {
    if (items.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(items))
    else localStorage.removeItem(QUEUE_KEY)
  } catch {
    /* private mode */
  }
  syncStatus(items.length)
}

function syncStatus(len = readQueue().length, busy = false, hadError = false) {
  setState({
    pendingWrites: len,
    writeStatus: len > 0 ? 'queued' : busy ? 'saving' : hadError ? 'error' : 'idle',
  })
}

export const queueCount = () => readQueue().length

/** Transient transport errors that should queue instead of rolling back UI. */
function isTransientError(err: unknown): boolean {
  if (!navigator.onLine) return true
  const msg = String((err as Error)?.message ?? err ?? '')
  if (/unauthorized|unknown action|unknown table|required|not found|HTTP 40[0134]/i.test(msg)) return false
  return /failed to fetch|network|timeout|load failed|unexpected response|HTTP 5\d\d|offline/i.test(msg) || err instanceof TypeError
}

export type SendOutcome<T = Record<string, unknown>> = {
  queued: boolean
  data?: T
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
    await flushQueue()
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

export async function flushQueue(): Promise<number> {
  if (flushing || getState().demo || !navigator.onLine) return 0
  let q = readQueue()
  if (!q.length) {
    syncStatus(0, false)
    return 0
  }
  flushing = true
  syncStatus(q.length, true)
  let sent = 0
  try {
    while (q.length > 0 && navigator.onLine) {
      const head = q[0]
      try {
        await gasCall(head.action, head.payload)
        q = q.slice(1)
        sent++
        saveQueue(q)
      } catch (err) {
        if (isTransientError(err)) {
          q[0] = { ...head, tries: head.tries + 1 }
          saveQueue(q)
          break
        }
        // Drop poisoned non-transient item so queue doesn't wedge forever.
        q = q.slice(1)
        saveQueue(q)
      }
    }
  } finally {
    flushing = false
    syncStatus(readQueue().length, false)
  }
  return sent
}

export function clearQueue(): void {
  saveQueue([])
}

export function installQueueFlush(): void {
  if (installed) return
  installed = true
  syncStatus(readQueue().length, false)
  addEventListener('online', () => { flushQueue().catch(() => {}) })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') flushQueue().catch(() => {})
  })
  setInterval(() => {
    if (navigator.onLine && readQueue().length > 0) flushQueue().catch(() => {})
  }, 45_000)
}
