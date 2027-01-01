import { useEffect, useState } from 'preact/hooks'
import { gasCall } from './gas'
import { dateOnly } from './db'
import { cacheRows, readCachedRows } from './cache'
import { enqueueOrSend } from './queue'
import { getState, toast } from './store'

/**
 * Lazy-loaded tables (fetched on demand when a screen opens them).
 * Uses stale-while-revalidate localStorage caching so Education & Health open instantaneously.
 */
export type RowTable =
  | 'records'
  | 'assets'
  | 'asset_logs'
  | 'books'
  | 'inventory_items'
  | 'courses'
  | 'degree_reqs'
  | 'scholarships'
  | 'key_dates'
  | 'edu_schools'
  | 'edu_courses'
  | 'ring_days'
  | 'feedback'
  | 'file_redundancies'
  | 'habits'
  | 'habit_logs'

type Row = { id: string | number } & Record<string, unknown>
const cache = new Map<RowTable, Row[]>()
const loading = new Map<RowTable, Promise<void>>()
const subs = new Map<RowTable, Set<() => void>>()
const demoRows = new Map<RowTable, () => Row[]>()
const failed = new Map<RowTable, 'stale' | 'unavailable'>()

/** Why the last load of a table failed, so screens can tell "no rows" from "no answer". */
export const rowsFailure = (t: RowTable) => failed.get(t) ?? null

const ORDER: Record<RowTable, [string, boolean]> = {
  records: ['name', true],
  assets: ['sort', true],
  asset_logs: ['done_on', false],
  books: ['sort', true],
  inventory_items: ['name', true],
  courses: ['sort', true],
  degree_reqs: ['sort', true],
  scholarships: ['deadline', true],
  key_dates: ['day', true],
  edu_schools: ['sort', true],
  edu_courses: ['term_order', true],
  ring_days: ['day', false],
  feedback: ['created_at', false],
  file_redundancies: ['logged_at', false],
  habits: ['sort', true],
  habit_logs: ['day', false],
}

const DATE_FIELDS = ['day', 'expires_on', 'done_on', 'started_on', 'finished_on', 'starts_on', 'ends_on', 'deadline', 'decision_on', 'acquired_on']

function normalizeRow(r: Row): Row {
  const out: Row = { ...r }
  for (const k of DATE_FIELDS) {
    if (k in out && out[k] != null && out[k] !== '') out[k] = dateOnly(out[k])
  }
  return out
}

function sortRows(t: RowTable, rows: Row[]): Row[] {
  const [col, asc] = ORDER[t]
  return [...rows].sort((a, b) => {
    const va = a[col]
    const vb = b[col]
    if (va == null && vb == null) return 0
    if (va == null) return 1 // nulls last
    if (vb == null) return -1
    let cmp = 0
    if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb
    else cmp = String(va).localeCompare(String(vb))
    return asc ? cmp : -cmp
  })
}

export function registerDemo(t: RowTable, f: () => Row[]) {
  demoRows.set(t, f)
  if (getState().demo && !cache.has(t)) {
    set(t, f(), false)
  }
}
const notify = (t: RowTable) => subs.get(t)?.forEach((f) => f())
const set = (t: RowTable, rows: Row[], persist = true) => {
  cache.set(t, rows)
  if (persist && !getState().demo) cacheRows(t, rows)
  notify(t)
}

export function peekRows<T>(t: RowTable): T[] | undefined {
  if (cache.has(t)) return cache.get(t) as T[]
  if (!getState().demo) {
    const disk = readCachedRows<Row>(t)
    if (disk) {
      cache.set(t, disk)
      return disk as T[]
    }
  }
  return undefined
}

export function clearRows() {
  cache.clear()
  loading.clear()
  failed.clear()
}

export function loadRows(t: RowTable, force = false) {
  if (!getState().demo && !cache.has(t)) {
    const disk = readCachedRows<Row>(t)
    if (disk) cache.set(t, disk)
  }
  if (cache.has(t) && !force) return Promise.resolve()
  if (loading.has(t)) return loading.get(t)!
  const p = (async () => {
    if (getState().demo) {
      const gen = demoRows.get(t)
      if (!gen) return // Wait for lazy route chunk to call registerDemo(t, ...)
      set(t, gen(), false)
      return
    }
    try {
      const res = await gasCall<{ rows?: Row[] }>('rows', { table: t })
      const normalized = (res.rows ?? []).map(normalizeRow)
      failed.delete(t)
      set(t, sortRows(t, normalized), true)
    } catch (e) {
      // A second failure after an empty fallback is still "unavailable", not stale data.
      if (!cache.has(t)) {
        failed.set(t, 'unavailable')
        toast(`Couldn’t load: ${(e as Error).message}`, 'error')
        set(t, [], false)
      } else {
        if (failed.get(t) !== 'unavailable') failed.set(t, 'stale')
        notify(t)
      }
    }
  })().finally(() => loading.delete(t))
  loading.set(t, p)
  return p
}

export function useRows<T>(t: RowTable): T[] | null {
  const [, force] = useState(0)
  useEffect(() => {
    const f = () => force((n) => n + 1)
    if (!subs.has(t)) subs.set(t, new Set())
    subs.get(t)!.add(f)
    const hadDisk = !getState().demo && !cache.has(t) && !!peekRows<T>(t)
    loadRows(t, hadDisk) // if rendered from disk cache, revalidate quietly in background
    return () => {
      subs.get(t)?.delete(f)
    }
  }, [t])
  return peekRows<T>(t) ?? null
}

export async function addRow<T extends Record<string, unknown>>(t: RowTable, row: T) {
  const full = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row } as Row
  set(t, sortRows(t, [full, ...(cache.get(t) ?? [])]))
  if (getState().demo) return full
  try {
    await enqueueOrSend('insert', { table: t, row: full })
  } catch (e) {
    set(t, (cache.get(t) ?? []).filter((r) => r.id !== full.id))
    toast(`Couldn’t save: ${(e as Error).message}`, 'error')
    throw e
  }
  return full
}

export async function patchRow(t: RowTable, id: string | number, patch: Record<string, unknown>) {
  const prev = cache.get(t)?.find((r) => r.id === id)
  set(t, (cache.get(t) ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)))
  if (getState().demo) return
  try {
    await enqueueOrSend('update', { table: t, id, patch })
  } catch (e) {
    if (prev) set(t, (cache.get(t) ?? []).map((r) => (r.id === id ? prev : r)))
    toast(`Couldn’t save: ${(e as Error).message}`, 'error')
    throw e
  }
}

export async function dropRow(t: RowTable, id: string | number) {
  const prev = cache.get(t) ?? []
  set(t, prev.filter((r) => r.id !== id))
  if (getState().demo) return
  try {
    await enqueueOrSend('delete', { table: t, id })
  } catch (e) {
    set(t, prev)
    toast(`Couldn’t delete: ${(e as Error).message}`, 'error')
    throw e
  }
}

/** Reloads every table a screen has opened, so the app matches the database. */
export function reloadAll() {
  return Promise.all([...cache.keys()].map((t) => loadRows(t, true)))
}
