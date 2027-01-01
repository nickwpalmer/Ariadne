/**
 * Client side of the assistant (gas/AI.js): typed replies, suggestions from Capture, and saving the
 * ones that were approved through the same calls the rest of the app uses.
 */
import { PRIVATE, gasCall, isConfigured } from './gas'
import { addTask, createCalEvent, insert, setTaskDone, update } from './db'
import { addRow, loadRows } from './rows'
import { getState } from './store'
import { parseQuick } from './parse'
import { fmtClock, fmtDay } from './dates'

export type AskSource = string | { n: number; label: string; href: string }
export type AskReply = { text?: string; provider?: string; sources?: AskSource[]; notice?: string | null; offline?: boolean; message?: string }
export type AiStatus = { configured: boolean; model: string; today_usd: number; month_usd: number; daily_cap_usd: number; monthly_cap_usd: number; calls: number }

type Of<T extends string, D> = { type: T; quote: string | null; warning: string | null; data: D }
export type Suggestion =
  | Of<'task', { title: string; notes: string | null; due_date: string | null; due_time: string | null; priority: number; area_id: string | null; estimate_min: number | null; tags: string[] }>
  | Of<'change', { id: string; title: string; was: string | null; done: boolean; patch: { due_date?: string; due_time?: string } }>
  | Of<'event', { title: string; day: string; start: string; end: string | null; location: string | null }>
  | Of<'log', { asset_id: string; asset: string; done_on: string; what: string; miles: number | null; cost: number | null; where_done: string | null; notes: string | null }>
  | Of<'journal', { body: string }>
  | Of<'note', { title: string; body: string | null }>
export type Sorted = { items?: Suggestion[]; notice?: string | null; offline?: boolean; message?: string }

/** The live app or the private build, never the demo. */
export const canAsk = () => !getState().demo && (PRIVATE || isConfigured())
/** The private server has no Capture sorting yet. */
export const canSort = () => getState().demo || (!PRIVATE && isConfigured())

export const askAssistant = (question: string) => gasCall<AskReply>('ask', { question })
export const assistantStatus = () => gasCall<AiStatus>('ai_status')

export async function sortNote(text: string): Promise<Sorted> {
  return getState().demo ? demoSort(text) : gasCall<Sorted>('ai_capture', { text })
}

/** The demo has no assistant, so it shows the same cards using the ordinary quick-add rules. */
function demoSort(text: string): Sorted {
  const items = text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 15).map((line): Suggestion => {
    const base = { quote: line, warning: null }
    if (/\b(slept|felt|feeling)\b/i.test(line)) return { ...base, type: 'journal', data: { body: line } }
    const p = parseQuick(line, getState().areas, [])
    return {
      ...base, type: 'task',
      data: { title: p.title || line, notes: null, due_date: p.due_date, due_time: p.due_time, priority: p.priority, area_id: p.area_id, estimate_min: p.estimate_min, tags: p.tags },
    }
  })
  return { items, notice: 'Demo: sorted by simple rules on this device, without the assistant.' }
}

export async function saveSuggestion(s: Suggestion) {
  switch (s.type) {
    case 'task': {
      const d = s.data
      return addTask({ ...d, source: 'ai', status: d.due_date || d.area_id || d.tags.length ? 'open' : 'inbox' })
    }
    case 'change': {
      if (!getState().tasks.some((t) => t.id === s.data.id)) throw new Error('That task is no longer in your list.')
      if (Object.keys(s.data.patch).length) await update('tasks', s.data.id, s.data.patch)
      if (s.data.done) await setTaskDone(s.data.id, true)
      return
    }
    case 'event': {
      const at = (time: string) => new Date(`${s.data.day}T${time}:00`)
      const start = at(s.data.start)
      const end = s.data.end ? at(s.data.end) : new Date(start.getTime() + 3600e3)
      return createCalEvent({ calendar: 'Main', title: s.data.title, starts_at: start.toISOString(), ends_at: end.toISOString(), location: s.data.location })
    }
    case 'log': {
      const { asset: _, ...row } = s.data
      await loadRows('asset_logs') // so the car's page keeps its earlier entries
      return addRow('asset_logs', row)
    }
    case 'journal':
      return insert('journal_entries', { body: s.data.body, title: null, mood: null, area_id: null, tags: [], author: 'nick', occurred_at: new Date().toISOString() })
    case 'note':
      return insert('notes', { title: s.data.title, body: s.data.body, pinned: false, tags: [], area_id: null })
  }
}

const day = (k: string) => fmtDay(k).replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase())

/** One plain line under the title saying what will be saved. */
export function describe(s: Suggestion): string {
  const parts: (string | null | false)[] = []
  if (s.type === 'task') {
    const d = s.data
    const area = getState().areas.find((a) => a.id === d.area_id)?.name
    parts.push(
      d.due_date ? `Due ${day(d.due_date)}${d.due_time ? ` at ${fmtClock(d.due_time)}` : ''}` : 'No date',
      d.tags[0]?.replace(/-/g, ' ') ?? null, area ?? null, d.estimate_min ? `${d.estimate_min} min` : null,
      d.priority === 3 ? 'High priority' : d.priority === 2 ? 'Medium priority' : null, d.notes,
    )
  } else if (s.type === 'change') {
    const { patch, was, done } = s.data
    if (patch.due_date) parts.push(`${was ? `From ${day(was)} to` : 'Due'} ${day(patch.due_date)}`)
    if (patch.due_time) parts.push(`at ${fmtClock(patch.due_time)}`)
    if (done) parts.push('Mark as done')
  } else if (s.type === 'event') {
    parts.push(day(s.data.day), `${fmtClock(s.data.start)}${s.data.end ? ` to ${fmtClock(s.data.end)}` : ', 1 hour'}`, s.data.location)
  } else if (s.type === 'log') {
    const d = s.data
    parts.push(d.asset, day(d.done_on), d.miles != null && `${d.miles.toLocaleString()} miles`, d.cost != null && `$${d.cost}`, d.where_done, d.notes)
  } else if (s.type === 'note') parts.push(s.data.body)
  const line = parts.filter(Boolean).join(' · ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}

// Suggestions wait on this device until they are added or skipped, so closing Capture loses nothing.
const DRAFT = 'ariadne-sorted-note'
export type SortDraft = { text: string; items: Suggestion[]; notice: string | null }
export function readSortDraft(): SortDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as SortDraft | null
    return d && Array.isArray(d.items) && d.items.length ? d : null
  } catch {
    return null
  }
}
export function writeSortDraft(d: SortDraft | null) {
  if (getState().demo) return
  try {
    if (d?.items.length) localStorage.setItem(DRAFT, JSON.stringify(d))
    else localStorage.removeItem(DRAFT)
  } catch {
    /* private mode */
  }
}
