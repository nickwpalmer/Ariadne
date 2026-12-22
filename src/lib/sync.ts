import { applyUpdateSoon } from './update'
import { bootstrap } from './db'
import { flushQueue } from './queue'
import { loadRows, peekRows, reloadAll } from './rows'
import { getState, setState, toast } from './store'
import { gasCall } from './gas'
import { relTime, fmtShort, daysBetween, today } from './dates'

/**
 * Sync with Google Workspace (Sheets, Calendar, Tasks), the Ultrahuman Ring, and GitHub Pages updates.
 */
export type SyncState = 'wait' | 'ok' | 'warn' | 'fail' | 'off'
export type SyncItem = { key: string; label: string; state: SyncState; detail: string }

const LABELS: [string, string][] = [
  ['data', 'Google Sheet'],
  ['tasks', 'Google Tasks'],
  ['app', 'App version'],
  ['calendar', 'Google Calendar'],
  ['ring', 'Ultrahuman ring'],
]

let running: Promise<void> | null = null
let hideTimer: number | undefined

function put(key: string, state: SyncState, detail: string) {
  const items = (getState().sync ?? []).map((i) => (i.key === key ? { ...i, state, detail } : i))
  setState({ sync: items })
}

/** Ask GitHub Pages for a newer version of the app. If there is one, the app reloads itself into it. */
export async function checkAppUpdate(): Promise<'new' | 'latest' | 'none'> {
  if (!('serviceWorker' in navigator)) return 'none'
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return 'none'
  await reg.update().catch(() => {})
  return reg.waiting || reg.installing ? 'new' : 'latest'
}

type RingDayRow = { id: string; day: string; vals?: { sleep_hours?: number | null }; fetched_at?: string | null }

/** When each outside source last brought something in. */
export type Times = { ringDay: string | null; ringAt: string | null }
export async function sourceTimes(): Promise<Times> {
  if (getState().demo) return { ringDay: today(), ringAt: new Date(Date.now() - 5 * 3600e3).toISOString() }
  if (!peekRows('ring_days')) await loadRows('ring_days').catch(() => {})
  const rows = peekRows<RingDayRow>('ring_days') ?? []
  const withSleep = rows.filter((r) => r.vals?.sleep_hours != null).sort((a, b) => b.day.localeCompare(a.day))[0]
  const latestFetch = rows
    .filter((r) => r.fetched_at)
    .sort((a, b) => String(b.fetched_at).localeCompare(String(a.fetched_at)))[0]
  return { ringDay: withSleep?.day ?? null, ringAt: latestFetch?.fetched_at ?? null }
}

/** Ask Apps Script to pull the latest nights from Ultrahuman, then refreshes. */
export async function syncRing(): Promise<[SyncState, string]> {
  if (getState().demo) return ['ok', 'Last night is in']
  try {
    const data = await gasCall<{
      ok?: boolean
      setup?: boolean
      latest?: string
      results?: { day: string; saved: boolean; note?: string }[]
      days?: { note?: string }[]
    }>('sync_ring')
    if (data?.setup) return ['off', 'Needs ULTRAHUMAN_TOKEN in Apps Script.']
    await Promise.all([loadRows('ring_days', true), bootstrap(true)])
    const t = await sourceTimes()
    if (!t.ringDay) {
      const note =
        data?.results?.find((r) => r.note && r.note !== 'not synced yet')?.note ??
        data?.days?.find((d) => d.note && d.note !== 'not synced yet')?.note
      return ['warn', note ?? 'No nights yet']
    }
    const behind = daysBetween(t.ringDay, today())
    return behind <= 0
      ? ['ok', 'Last night is in']
      : ['warn', `Newest night is ${fmtShort(t.ringDay)}. Open the Ultrahuman app so the ring uploads.`]
  } catch {
    return ['fail', 'Couldn’t reach the ring sync']
  }
}

/** Sync active tasks two-way with Google Tasks ("Life System" list for phone widgets). */
export async function syncGoogleTasks(): Promise<[SyncState, string]> {
  if (getState().demo) return ['ok', 'Synced to Life System list']
  try {
    const data = await gasCall<{
      ok?: boolean
      setup?: boolean
      pushed?: number
      completed?: number
      imported?: number
      error?: string
    }>('sync_tasks')
    if (data?.setup) return ['warn', 'Run setupAutoSync() in Apps Script to authorize Google Tasks']
    if ((data?.completed ?? 0) > 0 || (data?.imported ?? 0) > 0) await bootstrap(true)
    const parts = [
      data?.pushed ? `${data.pushed} pushed` : '',
      data?.completed ? `${data.completed} completed` : '',
      data?.imported ? `${data.imported} imported` : '',
    ].filter(Boolean)
    return ['ok', parts.length ? parts.join(' · ') : 'Up to date']
  } catch {
    return ['fail', 'Couldn’t sync Google Tasks']
  }
}

/** Pull everything fresh. Quiet runs (on resume, every few minutes) show nothing. */
export function syncAll(quiet = false) {
  if (running) return running
  if (!quiet) {
    window.clearTimeout(hideTimer)
    setState({ sync: LABELS.map(([key, label]) => ({ key, label, state: 'wait', detail: 'Checking…' })) })
  }
  const demo = getState().demo
  const step = async (key: string, f: () => Promise<[SyncState, string]>) => {
    if (quiet && key !== 'data') return
    try {
      const [s, d] = await f()
      if (!quiet) put(key, s, d)
    } catch {
      if (!quiet) put(key, 'fail', 'Couldn’t reach it')
    }
  }
  running = Promise.all([
    step('data', async () => {
      if (!demo) {
        const sent = await flushQueue().catch(() => 0)
        await Promise.all([bootstrap(true), reloadAll()])
        return ['ok', sent ? `Up to date · flushed ${sent} queued` : 'Up to date']
      }
      return ['ok', 'Up to date']
    }),
    step('tasks', syncGoogleTasks),
    step('app', async () => {
      if (demo) return ['ok', 'Latest version']
      const u = await checkAppUpdate()
      if (u === 'new') {
        setTimeout(applyUpdateSoon, 2500)
        return ['ok', 'New version found. Reloading…']
      }
      return ['ok', 'Latest version']
    }),
    step('ring', syncRing),
  ])
    .then(() => {
      if (quiet) return
      const s = getState().synced_at
      put('calendar', s ? 'ok' : 'off', s ? `Live · refreshed ${relTime(s)}` : 'Not refreshed yet')
      hideTimer = window.setTimeout(() => setState({ sync: null }), 7000)
    })
    .catch(() => {
      if (!quiet) toast('Couldn’t sync. Check your connection.', 'error')
    })
    .finally(() => {
      running = null
    })
  return running
}
