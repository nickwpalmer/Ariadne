/**
 * Stale-while-revalidate localStorage cache so the PWA opens instantly offline
 * or during Google Apps Script cold starts while refreshing cleanly in the background.
 */
const PREFIX = 'life_v3_'
const BOOT_KEY = `${PREFIX}boot`
const ROW_PREFIX = `${PREFIX}rows_`

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJSON(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val))
  } catch {
    /* quota or private mode — drop stale row caches cleanly if needed */
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i)
        if (k && k.startsWith(ROW_PREFIX)) localStorage.removeItem(k)
      }
      localStorage.setItem(key, JSON.stringify(val))
    } catch {
      /* ignore */
    }
  }
}

export function cacheBootstrap(raw: Record<string, unknown>): void {
  writeJSON(BOOT_KEY, { at: Date.now(), data: raw })
}

export function readCachedBootstrap(): Record<string, unknown> | null {
  const wrap = readJSON<{ at?: number; data?: Record<string, unknown> }>(BOOT_KEY)
  return wrap?.data ?? null
}

export function cacheRows(table: string, rows: unknown[]): void {
  writeJSON(`${ROW_PREFIX}${table}`, { at: Date.now(), rows })
}

export function readCachedRows<T>(table: string): T[] | null {
  const wrap = readJSON<{ at?: number; rows?: T[] }>(`${ROW_PREFIX}${table}`)
  return Array.isArray(wrap?.rows) ? wrap.rows : null
}

export function clearAllCaches(): void {
  try {
    const rm: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(PREFIX)) rm.push(k)
    }
    rm.forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
}
