/**
 * Data layer for Google Apps Script backend.
 * Reads: one POST ({ action: 'bootstrap' }) loads core tables + live Google Calendar into the store.
 * Writes: optimistic. The store updates immediately, then sends insert/update/delete/upsert_checkin to Apps Script;
 * on failure, the store rolls back and shows a toast.
 */
import { gasCall } from './gas'
import { getState, setState, toast, emptyData, type Data } from './store'
import type { Area, CalEvent, Checkin, Goal, JournalEntry, Log, Metric, Note, Person, Profile, Review, Task } from './types'
import { dayKey, fromKey } from './dates'
import { nextDue, resetChecklist } from './repeat'
import { aggMode } from './metrics'

export type Table = 'tasks' | 'logs' | 'checkins' | 'journal_entries' | 'notes' | 'goals' | 'people' | 'areas' | 'metrics'
const COLL: Record<Table, keyof Data> = {
  tasks: 'tasks',
  logs: 'logs',
  checkins: 'checkins',
  journal_entries: 'journal',
  notes: 'notes',
  goals: 'goals',
  people: 'people',
  areas: 'areas',
  metrics: 'metrics',
}

const isDemo = () => getState().demo
let inflight = 0
let lastLoad = 0
/** When the app last pulled data from the backend (0 if not yet). */
export const lastLoadedAt = () => lastLoad

type Row = { id: string } & Record<string, unknown>
const list = (t: Table) => getState()[COLL[t]] as unknown as Row[]
const put = (t: Table, rows: Row[]) => setState({ [COLL[t]]: rows } as Partial<Data>)

export function dateOnly(v: unknown): string | null {
  if (v == null || v === '') return null
  const s = String(v).trim()
  if (!s) return null
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s
}

export function strArr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String).filter(Boolean)
  if (typeof v === 'string' && v.trim()) {
    try {
      const parsed = JSON.parse(v)
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean)
    } catch {
      return v.split(',').map((x) => x.trim()).filter(Boolean)
    }
  }
  return []
}

export function jsonObj(v: unknown): Record<string, unknown> {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
  if (typeof v === 'string' && v.trim()) {
    try {
      const parsed = JSON.parse(v)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      /* ignore */
    }
  }
  return {}
}

function numOrNull(v: unknown): number | null {
  if (v === '' || v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function boolVal(v: unknown, fallback = false): boolean {
  if (typeof v === 'boolean') return v
  if (v === '' || v == null) return fallback
  return String(v).toLowerCase() === 'true' || v === 1 || v === '1'
}

export function hydrateBootstrap(raw: Record<string, unknown>) {
  const rawProfile = raw.profile as Record<string, unknown> | null | undefined
  const profile: Profile | null = rawProfile
    ? {
        id: String(rawProfile.id ?? 'nick'),
        display_name: rawProfile.display_name ? String(rawProfile.display_name) : null,
        timezone: String(rawProfile.timezone ?? 'America/Detroit'),
        settings: jsonObj(rawProfile.settings),
      }
    : null

  const areas: Area[] = ((raw.areas as Record<string, unknown>[] | undefined) ?? []).map((a) => ({
    id: String(a.id),
    key: String(a.key ?? ''),
    name: String(a.name ?? ''),
    color: a.color ? String(a.color) : null,
    icon: a.icon ? String(a.icon) : null,
    sort: Number(a.sort ?? 0),
    archived: boolVal(a.archived),
  }))

  const metrics: Metric[] = ((raw.metrics as Record<string, unknown>[] | undefined) ?? []).map((m) => ({
    id: String(m.id),
    area_id: m.area_id ? String(m.area_id) : null,
    key: String(m.key ?? ''),
    name: String(m.name ?? ''),
    kind: (m.kind as Metric['kind']) ?? 'number',
    unit: m.unit ? String(m.unit) : null,
    role: (m.role as Metric['role']) ?? 'track',
    target: numOrNull(m.target),
    target_period: (m.target_period as Metric['target_period']) ?? null,
    higher_is_better: m.higher_is_better == null ? null : boolVal(m.higher_is_better, true),
    icon: m.icon ? String(m.icon) : null,
    sort: Number(m.sort ?? 0),
    active: boolVal(m.active, true),
    show_today: boolVal(m.show_today, true),
  }))

  const tasks: Task[] = ((raw.tasks as Record<string, unknown>[] | undefined) ?? []).map((t) => ({
    id: String(t.id),
    area_id: t.area_id ? String(t.area_id) : null,
    goal_id: t.goal_id ? String(t.goal_id) : null,
    parent_id: t.parent_id ? String(t.parent_id) : null,
    title: String(t.title ?? ''),
    notes: t.notes ? String(t.notes) : null,
    status: (t.status as Task['status']) ?? 'open',
    priority: Number(t.priority ?? 0),
    due_date: dateOnly(t.due_date),
    due_time: t.due_time ? String(t.due_time) : null,
    scheduled_for: dateOnly(t.scheduled_for),
    estimate_min: numOrNull(t.estimate_min),
    completed_at: t.completed_at ? String(t.completed_at) : null,
    created_at: t.created_at ? String(t.created_at) : '',
    updated_at: t.updated_at ? String(t.updated_at) : undefined,
    tags: strArr(t.tags),
    source: t.source ? String(t.source) : undefined,
    recurrence: t.recurrence ? String(t.recurrence) : null,
    external_id: t.external_id ? String(t.external_id) : null,
  }))

  const logs: Log[] = ((raw.logs as Record<string, unknown>[] | undefined) ?? []).map((l) => ({
    id: String(l.id),
    metric_id: String(l.metric_id ?? ''),
    value_num: numOrNull(l.value_num),
    value_text: l.value_text ? String(l.value_text) : null,
    occurred_at: String(l.occurred_at ?? ''),
    note: l.note ? String(l.note) : null,
    source: String(l.source ?? 'daily'),
    external_id: l.external_id ? String(l.external_id) : null,
  }))

  const allCheckins = (raw.checkins as Record<string, unknown>[] | undefined) ?? []
  const checkins: Checkin[] = []
  const weeklyFromCheckins: Review[] = []

  for (const c of allCheckins) {
    const kind = String(c.kind ?? 'morning') as Checkin['kind']
    const day = dateOnly(c.day) ?? ''
    if (kind === 'weekly') {
      weeklyFromCheckins.push({
        id: String(c.id ?? day),
        week_start: day,
        wins: c.win ? String(c.win) : null,
        lessons: c.lesson ? String(c.lesson) : null,
        focus: strArr(c.top_three),
        rating: numOrNull(c.mood),
        data: jsonObj(c.data),
      })
      continue
    }
    checkins.push({
      id: c.id ? String(c.id) : undefined,
      kind: kind === 'night' ? 'night' : 'morning',
      day,
      mood: numOrNull(c.mood),
      energy: numOrNull(c.energy),
      stress: numOrNull(c.stress),
      focus: numOrNull(c.focus),
      sleep_quality: numOrNull(c.sleep_quality),
      intention: c.intention ? String(c.intention) : null,
      top_three: strArr(c.top_three),
      gratitude: strArr(c.gratitude),
      win: c.win ? String(c.win) : null,
      lesson: c.lesson ? String(c.lesson) : null,
      reflection: c.reflection ? String(c.reflection) : null,
      data: jsonObj(c.data),
    })
  }

  const rawReviews = ((raw.reviews as Record<string, unknown>[] | undefined) ?? []).map((r) => ({
    id: String(r.id),
    week_start: dateOnly(r.week_start) ?? '',
    wins: r.wins ? String(r.wins) : null,
    lessons: r.lessons ? String(r.lessons) : null,
    focus: strArr(r.focus),
    rating: numOrNull(r.rating),
    data: jsonObj(r.data),
  }))
  const reviewsByWeek = new Map<string, Review>()
  for (const r of [...rawReviews, ...weeklyFromCheckins]) {
    if (r.week_start) reviewsByWeek.set(r.week_start, r)
  }

  const goals: Goal[] = ((raw.goals as Record<string, unknown>[] | undefined) ?? []).map((g) => ({
    id: String(g.id),
    area_id: g.area_id ? String(g.area_id) : null,
    title: String(g.title ?? ''),
    why: g.why ? String(g.why) : null,
    status: (g.status as Goal['status']) ?? 'active',
    target_date: dateOnly(g.target_date),
    suggested: boolVal(g.suggested),
    next_step: g.next_step ? String(g.next_step) : null,
    progress: numOrNull(g.progress),
    sort: Number(g.sort ?? 0),
    horizon: g.horizon ? String(g.horizon) : null,
    created_at: g.created_at ? String(g.created_at) : '',
  }))

  const people: Person[] = ((raw.people as Record<string, unknown>[] | undefined) ?? []).map((p) => ({
    id: String(p.id),
    name: String(p.name ?? ''),
    relation: p.relation ? String(p.relation) : null,
    birthday: p.birthday ? String(p.birthday) : null,
    contact_every_days: numOrNull(p.contact_every_days),
    last_contact: dateOnly(p.last_contact),
    notes: p.notes ? String(p.notes) : null,
    phone: p.phone ? String(p.phone) : null,
    email: p.email ? String(p.email) : null,
    org: p.org ? String(p.org) : null,
  }))

  const rawJournal = (raw.journal ?? raw.journal_entries) as Record<string, unknown>[] | undefined
  const journal: JournalEntry[] = (rawJournal ?? []).map((j) => ({
    id: String(j.id),
    area_id: j.area_id ? String(j.area_id) : null,
    title: j.title ? String(j.title) : null,
    body: String(j.body ?? ''),
    mood: numOrNull(j.mood),
    tags: strArr(j.tags),
    occurred_at: String(j.occurred_at ?? j.created_at ?? ''),
    author: j.author ? (String(j.author) as JournalEntry['author']) : 'nick',
  }))

  const notes: Note[] = ((raw.notes as Record<string, unknown>[] | undefined) ?? []).map((n) => ({
    id: String(n.id),
    area_id: n.area_id ? String(n.area_id) : null,
    title: String(n.title ?? ''),
    body: n.body ? String(n.body) : null,
    pinned: boolVal(n.pinned),
    tags: strArr(n.tags),
    updated_at: String(n.updated_at ?? n.created_at ?? ''),
  }))

  const events: CalEvent[] = ((raw.events as Record<string, unknown>[] | undefined) ?? []).map((e) => ({
    id: String(e.id),
    title: String(e.title ?? '(Untitled)'),
    starts_at: String(e.starts_at ?? ''),
    ends_at: e.ends_at ? String(e.ends_at) : null,
    all_day: boolVal(e.all_day),
    location: e.location ? String(e.location) : null,
    calendar_name: e.calendar_name ? String(e.calendar_name) : null,
    description: e.description ? String(e.description) : null,
  }))

  lastLoad = Date.now()
  setState({
    ...emptyData(),
    profile,
    areas,
    metrics,
    tasks,
    logs,
    checkins,
    journal,
    notes,
    goals,
    people,
    reviews: [...reviewsByWeek.values()],
    events,
    synced_at: raw.synced_at ? String(raw.synced_at) : new Date().toISOString(),
    loaded: true,
  })
}

async function send<T>(action: string, payload: Record<string, unknown> = {}) {
  inflight++
  try {
    return await gasCall<T>(action, payload)
  } finally {
    inflight--
  }
}

// ---------- reads ----------
export async function bootstrap(force = false) {
  if (isDemo()) return
  if (!force && (inflight > 0 || Date.now() - lastLoad < 30_000)) return
  lastLoad = Date.now()
  let data: Record<string, unknown>
  try {
    data = await gasCall<Record<string, unknown>>('bootstrap')
  } catch (e) {
    lastLoad = 0
    throw e
  }
  if (inflight > 0) return // a write is mid-flight; next refresh will catch up
  hydrateBootstrap(data)
}

export function clearData() {
  lastLoad = 0
  setState({ ...emptyData(), loaded: false })
}

/** Refresh when the app comes back to the foreground, so Gemini's writes and live calendar show up. */
export function installRefresh() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && getState().connected) {
      bootstrap().catch(() => {})
      import('./rows').then((m) => m.reloadAll())
    }
  })
  setInterval(() => {
    if (document.visibilityState === 'visible' && getState().connected) bootstrap().catch(() => {})
  }, 5 * 60_000)
}

// ---------- generic optimistic writes ----------
const now = () => new Date().toISOString()
export const newId = () => crypto.randomUUID()

export async function insert<T extends Record<string, unknown>>(t: Table, row: T): Promise<T & { id: string }> {
  const full = { id: newId(), created_at: now(), updated_at: now(), ...row } as T & { id: string }
  put(t, [...list(t), full as unknown as Row])
  if (isDemo()) return full
  try {
    await send('insert', { table: t, row: full })
  } catch (e) {
    put(t, list(t).filter((r) => r.id !== full.id))
    toast(`Couldn’t save: ${(e as Error).message}`)
    throw e
  }
  return full
}

export async function update(t: Table, id: string, patch: Record<string, unknown>) {
  const prev = list(t).find((r) => r.id === id)
  put(t, list(t).map((r) => (r.id === id ? { ...r, ...patch, updated_at: now() } : r)))
  if (isDemo()) return
  try {
    await send('update', { table: t, id, patch })
  } catch (e) {
    if (prev) put(t, list(t).map((r) => (r.id === id ? prev : r)))
    toast(`Couldn’t save: ${(e as Error).message}`)
    throw e
  }
}

export async function remove(t: Table, id: string) {
  const prev = list(t).find((r) => r.id === id)
  put(t, list(t).filter((r) => r.id !== id))
  if (isDemo()) return
  try {
    await send('delete', { table: t, id })
  } catch (e) {
    if (prev) put(t, [...list(t), prev])
    toast(`Couldn’t delete: ${(e as Error).message}`)
    throw e
  }
}

/** Re-insert a row that was just deleted (for Undo). */
export async function restore(t: Table, row: Row) {
  put(t, [...list(t), row])
  if (isDemo()) return
  try {
    await send('insert', { table: t, row })
  } catch (e) {
    toast((e as Error).message)
  }
}

// ---------- tasks ----------
export const addTask = (t: Partial<Task> & { title: string }) =>
  insert('tasks', {
    status: 'open',
    priority: 0,
    tags: [],
    area_id: null,
    goal_id: null,
    notes: null,
    due_date: null,
    due_time: null,
    scheduled_for: null,
    estimate_min: null,
    completed_at: null,
    source: 'app',
    ...t,
  })

/** Done or not done. A repeating task leaves a done copy and comes back open on its next day. */
export async function setTaskDone(id: string, done: boolean) {
  const t = getState().tasks.find((x) => x.id === id)
  await update('tasks', id, { status: done ? 'done' : 'open', completed_at: done ? now() : null })
  if (!t?.recurrence) return
  const tag = `repeat-of:${id}`
  const due = nextDue(t.recurrence, t.due_date)
  if (done) {
    const dup = getState().tasks.some(
      (x) =>
        x.external_id === tag ||
        (x.id !== id && x.status !== 'done' && x.title === t.title && x.recurrence === t.recurrence && x.due_date === due),
    )
    if (dup) return
    const { id: _i, created_at: _c, updated_at: _u, completed_at: _d, ...rest } = t
    await addTask({
      ...rest,
      title: t.title,
      status: 'open',
      due_date: due,
      scheduled_for: null,
      notes: resetChecklist(t.notes),
      source: 'app',
      external_id: tag,
    }).catch(() => {})
  } else {
    const next = getState().tasks.find(
      (x) =>
        x.status !== 'done' &&
        (x.external_id === tag || (x.id !== id && x.title === t.title && x.recurrence === t.recurrence && x.due_date === due)),
    )
    if (next) await remove('tasks', next.id).catch(() => {})
  }
}

// ---------- check-ins ----------
export async function saveCheckin(c: Checkin) {
  const { id: _id, ...rest } = c
  const existing = getState().checkins.find((x) => x.kind === c.kind && x.day === c.day)
  const row = { ...(existing ?? {}), ...rest, id: existing?.id ?? newId() }
  setState({ checkins: [...getState().checkins.filter((x) => x !== existing), row] })
  if (isDemo()) return
  try {
    await send('upsert_checkin', { row: { ...rest, id: row.id } })
  } catch (e) {
    toast(`Couldn’t save: ${(e as Error).message}`)
    throw e
  }
}

export async function saveWeeklyReview(
  ws: string,
  r: { wins: string | null; lessons: string | null; focus: string[]; rating: number | null; data: Record<string, unknown> },
) {
  const existing = getState().reviews.find((x) => x.week_start === ws)
  const next: Review = { id: existing?.id ?? newId(), week_start: ws, ...r }
  setState({ reviews: [...getState().reviews.filter((x) => x.week_start !== ws), next] })
  if (isDemo()) return
  try {
    await send('upsert_checkin', {
      row: {
        id: next.id,
        kind: 'weekly',
        day: ws,
        mood: r.rating,
        win: r.wins,
        lesson: r.lessons,
        top_three: r.focus,
        data: r.data,
      },
    })
  } catch (e) {
    toast(`Couldn’t save: ${(e as Error).message}`)
    throw e
  }
}

// ---------- daily log ----------
/** A whole-day entry sits at local noon so it always lands on the right day. */
export const noonOf = (day: string) => {
  const d = fromKey(day)
  d.setHours(12, 0, 0, 0)
  return d.toISOString()
}
const sameDay = (l: Log, day: string) => dayKey(new Date(l.occurred_at)) === day

export function dayEntries(metricId: string, day: string) {
  const logs = getState().logs.filter((l) => l.metric_id === metricId && sameDay(l, day))
  return { daily: logs.find((l) => l.source === 'daily') ?? null, timed: logs.filter((l) => l.source !== 'daily') }
}

const pending = new Map<string, number>()
const pendingCreate = new Set<string>()

/** Set the day's value for a tracker. For sum-type trackers, timed entries count toward it. */
export function setDaily(m: Metric, day: string, value: number | null, text?: string | null) {
  const { daily, timed } = dayEntries(m.id, day)
  const sum = aggMode(m) === 'sum'
  const timedSum = timed.reduce((a, l) => a + Number(l.value_num ?? 0), 0)
  let v = value == null ? null : sum ? Math.max(0, value - timedSum) : value
  if (v != null) v = Math.round(v * 100) / 100
  let logs = getState().logs
  let row: Log | null = daily
  if (value == null && text == null) {
    logs = logs.filter((l) => l !== daily)
    row = null
  } else if (daily) {
    row = { ...daily, value_num: v, value_text: text ?? daily.value_text }
    logs = logs.map((l) => (l === daily ? row! : l))
  } else {
    row = { id: newId(), metric_id: m.id, value_num: v, value_text: text ?? null, occurred_at: noonOf(day), note: null, source: 'daily' }
    pendingCreate.add(row.id)
    logs = [row, ...logs]
  }
  setState({ logs })
  if (isDemo()) return
  const key = `${m.id}:${day}`
  if (!pending.has(key)) inflight++
  window.clearTimeout(pending.get(key))
  const id = row?.id ?? daily?.id
  pending.set(
    key,
    window.setTimeout(async () => {
      pending.delete(key)
      try {
        const cur = id ? getState().logs.find((l) => l.id === id) : undefined
        if (!cur) {
          if (id && !pendingCreate.has(id)) await gasCall('delete', { table: 'logs', id })
          if (id) pendingCreate.delete(id)
        } else if (pendingCreate.has(cur.id)) {
          await gasCall('insert', {
            table: 'logs',
            row: {
              id: cur.id,
              metric_id: cur.metric_id,
              value_num: cur.value_num,
              value_text: cur.value_text,
              occurred_at: cur.occurred_at,
              note: cur.note,
              source: 'daily',
            },
          })
          pendingCreate.delete(cur.id)
        } else {
          await gasCall('update', {
            table: 'logs',
            id: cur.id,
            patch: {
              value_num: cur.value_num,
              value_text: cur.value_text,
              occurred_at: cur.occurred_at,
              note: cur.note,
              source: 'daily',
            },
          })
        }
      } catch (e) {
        toast(`Couldn’t save ${m.name.toLowerCase()}: ${(e as Error).message}`)
      } finally {
        inflight--
      }
    }, 600),
  )
}

export const addTimedLog = (metric_id: string, value_num: number | null, value_text: string | null, note: string | null, occurred_at: string) =>
  insert('logs', { metric_id, value_num, value_text, note, occurred_at, source: 'app' })

// ---------- profile ----------
export async function saveProfile(p: { display_name?: string; settings?: Record<string, unknown> }) {
  const cur = getState().profile
  if (cur) setState({ profile: { ...cur, ...p, settings: { ...cur.settings, ...(p.settings ?? {}) } } })
  if (isDemo()) return
  const next = getState().profile
  await send('update', {
    table: 'profiles',
    id: next?.id || 'nick',
    patch: { display_name: next?.display_name ?? null, settings: next?.settings ?? {} },
  })
}

export async function saveArea(a: { id?: string; name: string; color?: string | null; archived?: boolean }) {
  if (a.id) return update('areas', a.id, a)
  const key = a.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '_' + Date.now().toString(36)
  return insert('areas', { ...a, key, icon: null, sort: getState().areas.length + 1, archived: false })
}

export async function saveMetric(m: Partial<Metric> & { name: string }) {
  if (m.id) return update('metrics', m.id, m)
  const key = m.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '_' + Date.now().toString(36)
  return insert('metrics', {
    icon: null,
    target: null,
    target_period: null,
    unit: null,
    area_id: null,
    higher_is_better: true,
    active: true,
    show_today: true,
    ...m,
    key,
    sort: getState().metrics.length + 1,
  })
}
