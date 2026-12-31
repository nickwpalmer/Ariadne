/**
 * Data layer for Google Apps Script backend.
 * Reads: hydrates synchronously from SWR cache on boot, then refreshes live data + Google Calendar.
 * Writes: optimistic UI + offline FIFO queue via enqueueOrSend. Only genuine server rejections roll back.
 */
import { gasCall } from './gas'
import { cacheBootstrap, readCachedBootstrap, clearAllCaches } from './cache'
import { clearDriveCache } from './drive'
import { clearFailedWrites, clearQueue, enqueueOrSend, flushQueue, getQueuedTables, installQueueFlush, queueCount } from './queue'
import { clearRows } from './rows'
import { getState, setState, toast, emptyData, type Data } from './store'
import type { Area, CalEvent, Checkin, CommuteBundle, DriveSummary, Goal, JournalEntry, Log, Metric, Note, Person, Profile, Review, Task } from './types'
import { DETROIT_TZ, dayKey, fromKey } from './dates'
import { nextDue, resetChecklist } from './repeat'
import { aggMode } from './metrics'

export { clearAllCaches }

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

/** Normalizes HH:mm, HH:mm:ss, or Sheets 1899-12-30 ISO Date strings to America/Detroit HH:mm. */
export function timeOnly(v: unknown): string | null {
  if (v == null || v === '') return null
  const s = String(v).trim()
  if (!s) return null
  const hhmm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (hhmm) return `${hhmm[1].padStart(2, '0')}:${hhmm[2]}`
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s)
    if (!Number.isNaN(d.getTime())) {
      try {
        const formatted = new Intl.DateTimeFormat('en-GB', {
          timeZone: DETROIT_TZ,
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(d)
        const m = formatted.match(/^(\d{2}):(\d{2})/)
        if (m) return `${m[1] === '24' ? '00' : m[1]}:${m[2]}`
      } catch {
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
      }
    }
  }
  return s
}

/** Preserves MM-DD or normalizes YYYY-MM-DD / ISO date strings cleanly. */
export function birthdayOnly(v: unknown): string | null {
  if (v == null || v === '') return null
  const s = String(v).trim()
  if (!s) return null
  if (/^\d{2}-\d{2}$/.test(s)) return s
  return dateOnly(s)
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

export function hydrateBootstrap(raw: Record<string, unknown>, persist = true, queuedTables?: Set<string>) {
  if (persist && !isDemo()) cacheBootstrap(raw)

  const rawProfile = raw.profile as Record<string, unknown> | null | undefined
  const profile: Profile | null = rawProfile
    ? {
        id: String(rawProfile.id ?? 'default'),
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
    due_time: timeOnly(t.due_time),
    scheduled_for: dateOnly(t.scheduled_for),
    estimate_min: numOrNull(t.estimate_min),
    resume: t.resume ? String(t.resume) : undefined,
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
    birthday: birthdayOnly(p.birthday),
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
    uid: e.uid ? String(e.uid) : undefined,
    title: String(e.title ?? '(Untitled)'),
    starts_at: String(e.starts_at ?? ''),
    ends_at: e.ends_at ? String(e.ends_at) : null,
    all_day: boolVal(e.all_day),
    location: e.location ? String(e.location) : null,
    calendar_name: e.calendar_name ? String(e.calendar_name) : null,
    writable: e.writable == null ? /^(Main|Classes)$/i.test(String(e.calendar_name ?? '')) : boolVal(e.writable),
    description: e.description ? String(e.description) : null,
  }))

  const commute = (raw.commute && typeof raw.commute === 'object' ? raw.commute : null) as CommuteBundle | null
  const drive = (raw.drive && typeof raw.drive === 'object' ? raw.drive : null) as DriveSummary | null

  if (queuedTables?.size && getState().loaded) {
    const cur = getState()
    const nextState: Partial<Data> & { loaded: boolean; synced_at: string; commute: CommuteBundle | null; drive: DriveSummary | null } = {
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
      commute,
      drive,
      synced_at: raw.synced_at ? String(raw.synced_at) : new Date().toISOString(),
      loaded: true,
    }
    if (queuedTables.has('profiles')) nextState.profile = cur.profile
    for (const tbl of queuedTables) {
      const k = COLL[tbl as Table]
      if (k) (nextState as Record<string, unknown>)[k] = cur[k]
    }
    lastLoad = Date.now()
    setState(nextState)
    return
  }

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
    commute,
    drive,
    synced_at: raw.synced_at ? String(raw.synced_at) : new Date().toISOString(),
    loaded: true,
  })
}

export function hydrateFromCache(): boolean {
  if (isDemo()) return false
  const cached = readCachedBootstrap()
  if (!cached) return false
  hydrateBootstrap(cached, false)
  lastLoad = 0 // allow immediate background refresh
  return true
}

async function send<T>(action: string, payload: Record<string, unknown> = {}) {
  inflight++
  try {
    return await enqueueOrSend<T>(action, payload)
  } finally {
    inflight--
  }
}

// ---------- reads ----------
export async function bootstrap(force = false) {
  if (isDemo()) return
  if (!force && (inflight > 0 || Date.now() - lastLoad < 30_000)) return
  await flushQueue().catch(() => 0)
  lastLoad = Date.now()
  let data: Record<string, unknown>
  try {
    data = await gasCall<Record<string, unknown>>('bootstrap')
  } catch (e) {
    lastLoad = 0
    throw e
  }
  if (inflight > 0) return // a write is mid-flight; next refresh will catch up
  const pendingTables = queueCount() > 0 ? getQueuedTables() : undefined
  if (pendingTables?.size && getState().loaded) {
    // Keep optimistic local slices for any tables with unsynced queued mutations.
    hydrateBootstrap(data, false, pendingTables)
    return
  }
  hydrateBootstrap(data, true)
}

export function clearData(dropCaches = false) {
  lastLoad = 0
  setState({ ...emptyData(), loaded: false })
  if (dropCaches) {
    clearAllCaches()
    clearQueue()
    clearFailedWrites()
    clearDriveCache()
    clearRows()
  }
}

let refreshInstalled = false
let lastRowsReload = 0

/** Refresh when the app comes back to the foreground, so Gemini's writes and live calendar show up. */
export function installRefresh() {
  if (refreshInstalled) return
  refreshInstalled = true
  installQueueFlush()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && getState().connected) {
      bootstrap().catch(() => {})
      if (Date.now() - lastRowsReload > 30_000) {
        lastRowsReload = Date.now()
        import('./rows').then((m) => m.reloadAll())
      }
    }
  })
  setInterval(() => {
    if (document.visibilityState === 'visible' && getState().connected) bootstrap().catch(() => {})
  }, 5 * 60_000)
}

// ---------- generic optimistic writes ----------
const now = () => new Date().toISOString()
export const newId = () => crypto.randomUUID()

export type InsertMeta = {
  deduped?: boolean
  doc_synced?: boolean
  doc_deduped?: boolean
  doc_error?: string
  warning?: string
}

export async function insert<T extends Record<string, unknown>>(t: Table, row: T): Promise<T & { id: string } & InsertMeta> {
  const full = { id: newId(), created_at: now(), updated_at: now(), ...row } as T & { id: string } & InsertMeta
  put(t, [...list(t), full as unknown as Row])
  if (isDemo()) return full
  try {
    const outcome = await send<InsertMeta & { row?: Record<string, unknown> }>('insert', { table: t, row: full })
    const data = outcome?.data
    if (data && typeof data === 'object') {
      const meta: InsertMeta = {}
      if (data.deduped !== undefined) meta.deduped = data.deduped
      if (data.doc_synced !== undefined) meta.doc_synced = data.doc_synced
      if (data.doc_deduped !== undefined) meta.doc_deduped = data.doc_deduped
      if (data.doc_error !== undefined) meta.doc_error = data.doc_error
      if (data.warning !== undefined) meta.warning = data.warning
      return { ...full, ...meta }
    }
  } catch (e) {
    put(t, list(t).filter((r) => r.id !== full.id))
    toast(`Couldn’t save: ${(e as Error).message}`, 'error')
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
    toast(`Couldn’t save: ${(e as Error).message}`, 'error')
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
    toast(`Couldn’t delete: ${(e as Error).message}`, 'error')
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
    toast((e as Error).message, 'error')
  }
}

// ---------- calendar events CRUD ----------
export async function createCalEvent(input: {
  calendar: string
  title: string
  starts_at: string
  ends_at?: string | null
  all_day?: boolean
  location?: string | null
  description?: string | null
}) {
  const tempId = `local-${newId()}`
  const optimistic: CalEvent = {
    id: tempId,
    title: input.title,
    starts_at: input.starts_at,
    ends_at: input.ends_at ?? null,
    all_day: !!input.all_day,
    location: input.location ?? null,
    calendar_name: input.calendar || 'Main',
    writable: true,
    description: input.description ?? null,
  }
  setState({
    events: [...getState().events, optimistic].sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
  })
  if (isDemo()) return optimistic
  try {
    const out = await send<{ event?: CalEvent }>('create_event', input)
    if (out.data?.event) {
      setState({
        events: getState().events.map((e) => (e.id === tempId ? out.data!.event! : e)).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      })
      return out.data.event
    }
    return optimistic
  } catch (e) {
    setState({ events: getState().events.filter((e) => e.id !== tempId) })
    toast(`Couldn’t save event: ${(e as Error).message}`, 'error')
    throw e
  }
}

export async function updateCalEvent(
  id: string,
  calendar: string,
  patch: Partial<{ title: string; starts_at: string; ends_at: string | null; location: string | null; description: string | null }>,
) {
  const prev = getState().events.find((e) => e.id === id)
  setState({
    events: getState()
      .events.map((e) => (e.id === id ? { ...e, ...patch } : e))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
  })
  if (isDemo()) return
  try {
    const out = await send<{ event?: CalEvent }>('update_event', { id, calendar, patch })
    if (out.data?.event) {
      setState({
        events: getState().events.map((e) => (e.id === id ? out.data!.event! : e)).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      })
    }
  } catch (e) {
    if (prev) setState({ events: getState().events.map((ev) => (ev.id === id ? prev : ev)) })
    toast(`Couldn’t update event: ${(e as Error).message}`, 'error')
    throw e
  }
}

export async function deleteCalEvent(id: string, calendar: string) {
  const prev = getState().events.find((e) => e.id === id)
  setState({ events: getState().events.filter((e) => e.id !== id) })
  if (isDemo()) return
  try {
    await send('delete_event', { id, calendar })
  } catch (e) {
    if (prev) setState({ events: [...getState().events, prev].sort((a, b) => a.starts_at.localeCompare(b.starts_at)) })
    toast(`Couldn’t delete event: ${(e as Error).message}`, 'error')
    throw e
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

/** Done or not done. Repeating tasks spawn their next day; renewal check tasks verify updated policy dates or spawn a follow-up. */
export async function setTaskDone(id: string, done: boolean, reopen: 'doing' | 'open' = 'open') {
  const t = getState().tasks.find((x) => x.id === id)
  await update('tasks', id, { status: done ? 'done' : reopen, completed_at: done ? now() : null })
  if (done && t?.external_id?.startsWith('renewal:') && !isDemo()) {
    try {
      const [{ peekRows }, { planRenewalCompletionFollowup }, { today }] = await Promise.all([
        import('./rows'),
        import('./renewals'),
        import('./dates'),
      ])
      const recs = peekRows<import('./renewals').RenewalRecord>('records')
      if (recs?.length) {
        const followup = planRenewalCompletionFollowup(t, recs, getState().tasks, today())
        if (followup) {
          await addTask(followup).catch(() => {})
          toast('Follow-up scheduled for renewal update')
        } else {
          toast('Renewal up to date')
        }
      }
    } catch {
      /* non-fatal */
    }
  }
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
    const { id: _i, created_at: _c, updated_at: _u, completed_at: _d, resume: _place, ...rest } = t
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
  const prevCheckins = getState().checkins
  const existing = prevCheckins.find((x) => x.kind === c.kind && x.day === c.day)
  const row = { ...(existing ?? {}), ...rest, id: existing?.id ?? newId() }
  setState({ checkins: [...prevCheckins.filter((x) => x !== existing), row] })
  if (isDemo()) return
  try {
    await send('upsert_checkin', { row: { ...rest, id: row.id } })
  } catch (e) {
    setState({ checkins: prevCheckins })
    toast(`Couldn’t save: ${(e as Error).message}`, 'error')
    throw e
  }
}

export async function saveWeeklyReview(
  ws: string,
  r: { wins: string | null; lessons: string | null; focus: string[]; rating: number | null; data: Record<string, unknown> },
) {
  const prevReviews = getState().reviews
  const existing = prevReviews.find((x) => x.week_start === ws)
  const next: Review = { id: existing?.id ?? newId(), week_start: ws, ...r }
  setState({ reviews: [...prevReviews.filter((x) => x.week_start !== ws), next] })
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
    setState({ reviews: prevReviews })
    toast(`Couldn’t save: ${(e as Error).message}`, 'error')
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
const pendingServerId = new Map<string, string>()

/** Set the day's value for a tracker. For sum-type trackers, timed entries count toward it. */
export function setDaily(m: Metric, day: string, value: number | null, text?: string | null) {
  const { daily, timed } = dayEntries(m.id, day)
  const sum = aggMode(m) === 'sum'
  const timedSum = timed.reduce((a, l) => a + Number(l.value_num ?? 0), 0)
  let v = value == null ? null : sum ? Math.max(0, value - timedSum) : value
  if (v != null) v = Math.round(v * 100) / 100
  const key = `${m.id}:${day}`
  let logs = getState().logs
  let row: Log | null = daily
  if (value == null && text == null) {
    if (daily && !pendingCreate.has(daily.id)) {
      pendingServerId.set(key, daily.id)
    }
    logs = logs.filter((l) => l !== daily)
    row = null
  } else if (daily) {
    row = { ...daily, value_num: v, value_text: text ?? daily.value_text }
    logs = logs.map((l) => (l === daily ? row! : l))
  } else {
    const reusedId = pendingServerId.get(key)
    if (reusedId) {
      pendingServerId.delete(key)
      row = { id: reusedId, metric_id: m.id, value_num: v, value_text: text ?? null, occurred_at: noonOf(day), note: null, source: 'daily' }
    } else {
      row = { id: newId(), metric_id: m.id, value_num: v, value_text: text ?? null, occurred_at: noonOf(day), note: null, source: 'daily' }
      pendingCreate.add(row.id)
    }
    logs = [row, ...logs]
  }
  setState({ logs })
  if (isDemo()) return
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
          const targetId = id ?? pendingServerId.get(key)
          pendingServerId.delete(key)
          if (targetId && !pendingCreate.has(targetId)) await enqueueOrSend('delete', { table: 'logs', id: targetId })
          if (targetId) pendingCreate.delete(targetId)
        } else if (pendingCreate.has(cur.id)) {
          pendingServerId.delete(key)
          await enqueueOrSend('insert', {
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
          pendingServerId.delete(key)
          await enqueueOrSend('update', {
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
        toast(`Couldn’t save ${m.name.toLowerCase()}: ${(e as Error).message}`, 'error')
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
  try {
    await send('update', {
      table: 'profiles',
      id: next?.id || 'default',
      patch: { display_name: next?.display_name ?? null, settings: next?.settings ?? {} },
    })
  } catch (e) {
    setState({ profile: cur })
    toast(`Couldn’t save settings: ${(e as Error).message}`, 'error')
    throw e
  }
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

const ensuring = new Map<string, Promise<Metric>>()
/**
 * Find a tracker by its stable key, creating it once if missing (idempotent by key, never duplicated).
 * The optimistic row is in state synchronously, so a daily value can be set right after this resolves.
 */
export function ensureMetric(def: Partial<Metric> & Pick<Metric, 'key' | 'name' | 'kind' | 'role'>): Promise<Metric> {
  const found = getState().metrics.find((x) => x.key === def.key)
  if (found) return Promise.resolve(found)
  const busy = ensuring.get(def.key)
  if (busy) return busy
  const p = insert('metrics', {
    icon: null,
    target: null,
    target_period: null,
    unit: null,
    area_id: null,
    higher_is_better: true,
    active: true,
    show_today: false,
    sort: getState().metrics.length + 1,
    ...def,
  })
    .then((row) => getState().metrics.find((x) => x.key === def.key) ?? (row as unknown as Metric))
    .finally(() => ensuring.delete(def.key))
  ensuring.set(def.key, p)
  return p
}
