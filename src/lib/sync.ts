import { notifyUpdateAvailable } from './update'
import { bootstrap } from './db'
import { flushQueue } from './queue'
import { loadRows, peekRows, reloadAll } from './rows'
import { getState, setState, toast } from './store'
import { PRIVATE,gasCall } from './gas'
import { relTime, fmtShort, daysBetween, today } from './dates'
import { beginThreadLoading, endThreadLoading } from '../thread/store'

/**
 * Sync with Google Workspace (Sheets, Calendar, Tasks), the Ultrahuman Ring, and GitHub Pages updates.
 */
export type SyncState = 'wait' | 'ok' | 'warn' | 'fail' | 'off'
export type SyncItem = { key: string; label: string; state: SyncState; detail: string }

const LABELS: [string, string][] = [
  ['data', 'Ariadne DB'],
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

/** Ask GitHub Pages for a newer version of the app. If available, the UI prompts before reloading. */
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
export async function syncRing(skipBootstrap = false): Promise<[SyncState, string]> {
  if(PRIVATE)return ['off','Ring import paused']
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
    if (skipBootstrap) await loadRows('ring_days', true)
    else await Promise.all([loadRows('ring_days', true), bootstrap(true)])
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
  } catch (e) {
    const msg = String((e as Error)?.message ?? '')
    return ['fail', /busy/i.test(msg) ? 'Backend busy — retry shortly' : 'Couldn’t reach the ring sync']
  }
}

/** Sync active tasks two-way with Google Tasks ("Ariadne" list for phone widgets). */
export async function syncGoogleTasks(skipBootstrap = false): Promise<[SyncState, string]> {
  if(PRIVATE)return ['off','Tasks mirror paused']
  if (getState().demo) return ['ok', 'Synced to Ariadne list']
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
    if (!skipBootstrap && ((data?.completed ?? 0) > 0 || (data?.imported ?? 0) > 0)) await bootstrap(true)
    const parts = [
      data?.pushed ? `${data.pushed} pushed` : '',
      data?.completed ? `${data.completed} completed` : '',
      data?.imported ? `${data.imported} imported` : '',
    ].filter(Boolean)
    return ['ok', parts.length ? parts.join(' · ') : 'Up to date']
  } catch (e) {
    const msg = String((e as Error)?.message ?? '')
    return ['fail', /busy/i.test(msg) ? 'Backend busy — retry shortly' : 'Couldn’t sync Google Tasks']
  }
}

/** Pull everything fresh sequentially to avoid Apps Script LockService contention. */
export function syncAll(quiet = false) {
  if (running) return running
  if (!quiet) {
    window.clearTimeout(hideTimer)
    setState({ sync: LABELS.map(([key, label]) => ({ key, label, state: 'wait', detail: 'Checking…' })) })
    beginThreadLoading()
  }
  let syncOk = false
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
  running = (async () => {
    if (demo) {
      await step('data', async () => ['ok', 'Up to date'])
      await step('tasks', () => syncGoogleTasks(true))
      await step('app', async () => ['ok', 'Latest version'])
      await step('ring', () => syncRing(true))
      syncOk = true
      return
    }
    let sent = 0
    if (!quiet) {
      // Run app update check locally alongside serialized backend steps.
      const appCheck = step('app', async () => {
        const u = await checkAppUpdate()
        if (u === 'new') {
          notifyUpdateAvailable()
          return ['warn', 'New version ready — tap Update to refresh']
        }
        return ['ok', 'Latest version']
      })
      sent = await flushQueue(true).catch(() => 0)
      await step('tasks', () => syncGoogleTasks(true))
      await step('ring', () => syncRing(true))
      await step('data', async () => {
        await Promise.all([bootstrap(true), reloadAll()])
        return ['ok', sent ? `Up to date · flushed ${sent} queued` : 'Up to date']
      })
      await appCheck
      syncOk = true
    } else {
      await step('data', async () => {
        sent = await flushQueue().catch(() => 0)
        await Promise.all([bootstrap(true), reloadAll()])
        return ['ok', sent ? `Up to date · flushed ${sent} queued` : 'Up to date']
      })
      syncOk = true
    }
  })()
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
      if (!quiet) endThreadLoading(syncOk)
      running = null
    })
  return running
}
