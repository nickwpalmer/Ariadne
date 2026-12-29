/**
 * Stale-while-revalidate localStorage cache so the PWA opens instantly offline
 * or during Google Apps Script cold starts while refreshing cleanly in the background.
 */
const PREFIX = 'life_v3_'
const BOOT_KEY = `${PREFIX}boot`
const ROW_PREFIX = `${PREFIX}rows_`
const DRIVE_TREE_KEY = `${PREFIX}drive_tree`
const DRIVE_FOLDER_PREFIX = `${PREFIX}drive_folder_`
const MAX_CACHED_DRIVE_FOLDERS = 40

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
    /* quota or private mode — drop stale row/folder caches cleanly if needed */
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i)
        if (k && (k.startsWith(ROW_PREFIX) || k.startsWith(DRIVE_FOLDER_PREFIX))) {
          localStorage.removeItem(k)
        }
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

export function cacheDriveTree<T>(data: T): void {
  writeJSON(DRIVE_TREE_KEY, { at: Date.now(), data })
}

export function readCachedDriveTree<T>(): T | null {
  const wrap = readJSON<{ at?: number; data?: T }>(DRIVE_TREE_KEY)
  return wrap?.data ?? null
}

function pruneDriveFolderCaches(): void {
  try {
    const entries: { key: string; at: number }[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(DRIVE_FOLDER_PREFIX)) continue
      const wrap = readJSON<{ at?: number }>(k)
      entries.push({ key: k, at: typeof wrap?.at === 'number' ? wrap.at : 0 })
    }
    if (entries.length <= MAX_CACHED_DRIVE_FOLDERS) return
    entries.sort((a, b) => a.at - b.at)
    const dropCount = entries.length - MAX_CACHED_DRIVE_FOLDERS
    for (let i = 0; i < dropCount; i++) {
      localStorage.removeItem(entries[i]!.key)
    }
  } catch {
    /* ignore */
  }
}

export function cacheDriveFolder<T>(folderId: string, data: T): void {
  if (!folderId) return
  writeJSON(`${DRIVE_FOLDER_PREFIX}${folderId}`, { at: Date.now(), data })
  pruneDriveFolderCaches()
}

export function readCachedDriveFolder<T>(folderId: string): T | null {
  if (!folderId) return null
  const wrap = readJSON<{ at?: number; data?: T }>(`${DRIVE_FOLDER_PREFIX}${folderId}`)
  return wrap?.data ?? null
}

export function removeCachedDriveFolder(folderId: string): void {
  if (!folderId) return
  try {
    localStorage.removeItem(`${DRIVE_FOLDER_PREFIX}${folderId}`)
  } catch {
    /* ignore */
  }
}

export function clearDriveStorageCaches(): void {
  try {
    const rm: string[] = [DRIVE_TREE_KEY]
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(DRIVE_FOLDER_PREFIX)) rm.push(k)
    }
    rm.forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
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
