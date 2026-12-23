import { useEffect, useState } from 'preact/hooks'
import type { Area, Metric, Task, Log, Checkin, JournalEntry, Note, Goal, Person, Review, CalEvent, Profile, CommuteBundle, DriveSummary } from './types'

/**
 * One in-memory store. Everything the app shows is loaded immediately from cache or bootstrap
 * so screens render instantaneously; writes update memory immediately then persist cleanly.
 */
export type WriteStatus = 'idle' | 'saving' | 'queued' | 'error'

export type Data = {
  profile: Profile | null
  areas: Area[]; metrics: Metric[]; tasks: Task[]; logs: Log[]; checkins: Checkin[]
  journal: JournalEntry[]; notes: Note[]; goals: Goal[]; people: Person[]; reviews: Review[]; events: CalEvent[]
  commute: CommuteBundle | null
  drive: DriveSummary | null
  synced_at: string | null
}

type State = Data & {
  connected: boolean
  ready: boolean
  loaded: boolean
  demo: boolean
  toast: { id: number; text: string; tone?: 'ok' | 'error' | 'info'; undo?: () => void } | null
  /** Capture sheet: false, true, or the mode to open it in. */
  capture: boolean | 'task' | 'journal' | 'note' | 'mood'
  /** Person sheet: the id of the person to show, from anywhere their name appears. */
  person: string | 'new' | null
  /** The sync panel's rows while a sync is showing, or null. */
  sync: import('./sync').SyncItem[] | null
  /** How-you-feel sheet. */
  feel: boolean
  /** Background write / offline queue status. */
  writeStatus: WriteStatus
  pendingWrites: number
  /** Global Command Palette (Ctrl/Cmd+K), Feedback sheet, and Changelog modal. */
  searchOpen: boolean
  feedbackOpen: boolean
  changelogOpen: boolean
}

export const emptyData = (): Data => ({
  profile: null, areas: [], metrics: [], tasks: [], logs: [], checkins: [], journal: [], notes: [],
  goals: [], people: [], reviews: [], events: [], commute: null, drive: null, synced_at: null,
})

let state: State = {
  ...emptyData(),
  connected: false,
  ready: false,
  loaded: false,
  demo: false,
  toast: null,
  capture: false,
  person: null,
  sync: null,
  feel: false,
  writeStatus: 'idle',
  pendingWrites: 0,
  searchOpen: false,
  feedbackOpen: false,
  changelogOpen: false,
}
const subs = new Set<() => void>()
let queued = false

export const getState = () => state
export function setState(patch: Partial<State>) {
  state = { ...state, ...patch }
  // Batch bursts of updates into one render.
  if (!queued) { queued = true; queueMicrotask(() => { queued = false; subs.forEach((f) => f()) }) }
}

export function useStore<T>(pick: (s: State) => T): T {
  const [, force] = useState(0)
  useEffect(() => {
    const f = () => force((n) => n + 1)
    subs.add(f)
    return () => { subs.delete(f) }
  }, [])
  return pick(state)
}

let toastTimer: number | undefined
export function toast(text: string, arg?: (() => void) | 'ok' | 'error' | 'info') {
  window.clearTimeout(toastTimer)
  const undo = typeof arg === 'function' ? arg : undefined
  const tone: 'ok' | 'error' | 'info' =
    typeof arg === 'string'
      ? arg
      : undo
        ? 'ok'
        : /^(couldn['’]t|could not|failed|error|unauthorized|cannot read)/i.test(text.trim())
          ? 'error'
          : 'ok'
  setState({ toast: { id: Date.now(), text, tone, undo } })
  toastTimer = window.setTimeout(() => setState({ toast: null }), undo ? 5000 : tone === 'error' ? 4800 : 2800)
}

export const areaById = (id: string | null | undefined) => state.areas.find((a) => a.id === id)
export const areaByKey = (k: string) => state.areas.find((a) => a.key === k)
export const metricById = (id: string) => state.metrics.find((m) => m.id === id)
export const metricByKey = (k: string) => state.metrics.find((m) => m.key === k)

/** Every tag on a task, for list tiles and quick add (#shopping). */
export const allTags = () => [...new Set(getState().tasks.flatMap((t) => t.tags ?? []))]
