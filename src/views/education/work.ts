/**
 * Academic work: one list built from tasks, course key dates, course deliverables and
 * (if a feed ever supplies them) Canvas calendar events.
 *
 * Rules that keep it trustworthy:
 *  - Work is done only when a record says so. A date passing never completes anything.
 *  - Calendar events are read-only: they can be upcoming or past, never done or overdue.
 *  - Two records merge only on an exact match (same course, same title, same day) from
 *    different sources. Near matches stay separate and point at each other via `similar`.
 *  - All days are America/Detroit calendar days.
 */
import { useStore } from '../../lib/store'
import { peekRows, patchRow, rowsFailure, useRows, type RowTable } from '../../lib/rows'
import { setTaskDone } from '../../lib/db'
import { dayKey, daysBetween, detroitHHMM, fromKey } from '../../lib/dates'
import type { CalEvent, CourseDeliverable, CourseMeta, Task } from '../../lib/types'
import { canvasCourseOf, useKeyDates, type KeyDate } from '../School'
import { courseOf } from '../Tasks'
import type { Course } from './types'

export type WorkSource = 'task' | 'key_date' | 'deliverable' | 'calendar'
export type WorkKind = 'assignment' | 'exam' | 'date'
export type WorkStatus = 'open' | 'done' | 'cancelled'
export type WorkBucket = 'overdue' | 'today' | 'week' | 'later' | 'undated' | 'past' | 'done' | 'cancelled'

/** A stored record behind an item. Completing an item writes to every one of these. */
export type WorkRef = { source: WorkSource; id: string; courseId: string | null; done: boolean }

export type WorkItem = {
  /** Stable across reschedules: `<source>:<record id>`. */
  key: string
  source: WorkSource
  title: string
  kind: WorkKind
  /** Course codes this belongs to (usually one; empty when unknown). */
  courses: string[]
  /** The offering, when it can be told apart. Null if unknown. */
  courseId: string | null
  day: string | null
  time: string | null
  status: WorkStatus
  bucket: WorkBucket
  /** Days from today; negative is past. Null when undated. */
  daysAway: number | null
  completedAt: string | null
  /** False for calendar events and plain dates. */
  completable: boolean
  /** Primary record first, then any confirmed duplicates. */
  refs: WorkRef[]
  /** Keys of same-course, same-title items on a different day. Worth checking, not merged. */
  similar: string[]
  task?: Task
  keyDate?: KeyDate
  deliverable?: CourseDeliverable
  event?: CalEvent
}

export type SourceState = 'loading' | 'ok' | 'stale' | 'unavailable'
export type WorkSources = {
  tasks: SourceState
  keyDates: SourceState
  courses: SourceState
  /** 'none' means no Canvas events are present. It is not a sync status. */
  canvas: 'none' | 'present'
}

export type WorkInput = {
  tasks: Task[]
  keyDates: KeyDate[]
  courses: Course[]
  events: CalEvent[]
  educationAreaId?: string | null
}

export type Progress = { done: number; total: number; overdue: number; ratio: number | null }

export const norm = (x: string | null | undefined) => (x ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()

export function parseMeta(raw: Course['meta']): CourseMeta {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    return (JSON.parse(raw) as CourseMeta | null) ?? {}
  } catch {
    return {}
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Matches "MATH 102", "math-102" and "MATH102", but not "MATH 1020" or "AMATH 102". */
export function codeRe(code: string): RegExp | null {
  const parts = code.match(/[a-z]+|\d+/gi)
  return parts ? new RegExp(`(?<![a-z0-9])${parts.map(escapeRe).join('[ _-]?')}(?![a-z0-9])`, 'i') : null
}

/** Course codes for a task. Tags are explicit, so they win over words in the title. */
export function taskCourses(t: Task, known: string[] = []): string[] {
  const tags = t.tags ?? []
  const tagged = known.filter((c) => tags.some((g) => norm(g) === norm(c)))
  if (tagged.length) return tagged
  const guess = courseOf(t)
  const fromTag = guess && tags.some((g) => norm(g) === norm(guess))
  const titled = fromTag ? [] : known.filter((c) => codeRe(c)?.test(t.title))
  if (titled.length) return titled
  return guess ? [known.find((c) => norm(c) === norm(guess)) ?? guess] : []
}

/** Tasks-only counts for one course: what `useWork` returns. */
export function courseTaskSummary(code: string, tasks: Task[], events: CalEvent[]) {
  const mine = tasks.filter((t) => t.status !== 'dropped' && taskCourses(t, [code]).some((c) => norm(c) === norm(code)))
  const open = mine.filter((t) => t.status !== 'done')
  const doneTasks = mine.filter((t) => t.status === 'done')
  const canvas = events.filter((e) => isCanvasWork(e) && norm(canvasCourseOf(e.title)) === norm(code))
  return { total: mine.length, done: doneTasks.length, open, doneTasks, canvas }
}

const isCanvasWork = (e: CalEvent) => e.calendar_name === 'Canvas' && !/^lesson\b/i.test(e.title)

/** A real YYYY-MM-DD or null. Unreadable dates become undated rather than guessed. */
function validDay(v: unknown): string | null {
  const m = String(v ?? '').match(/^\d{4}-\d{2}-\d{2}/)
  if (!m) return null
  const d = fromKey(m[0])
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === m[0] ? m[0] : null
}

/** Sheet cells can arrive as booleans or as text, and the text "FALSE" is not done. */
const isTrue = (v: unknown) => v === true || v === 1 || /^(true|1)$/i.test(String(v ?? ''))

const DONE_STATUS = /^(done|complete|completed|submitted|graded)$/i
const CANCELLED_STATUS = /^(cancel?led|dropped)$/i
const EXAM_WORDS = /\b(exam|test|quiz|midterm|final)\b/i

type Draft = Omit<WorkItem, 'bucket' | 'daysAway' | 'similar'> & { ended?: boolean }

function offeringFor(codes: string[], day: string | null, courses: Course[]): string | null {
  if (codes.length !== 1) return null
  const same = courses.filter((c) => c.status !== 'dropped' && norm(c.code) === norm(codes[0]))
  if (same.length <= 1) return same[0]?.id ?? null
  if (!day) return null
  // Work can land a little before classes start or after they end.
  const hits = same.filter(
    (c) => c.starts_on && c.ends_on && daysBetween(c.starts_on, day) >= -30 && daysBetween(day, c.ends_on) >= -14,
  )
  return hits.length === 1 ? hits[0]!.id : null
}

function drafts({ tasks, keyDates, courses, events, educationAreaId }: WorkInput): Draft[] {
  const codes = [...new Map(courses.map((c) => [norm(c.code), c.code])).values()].filter(Boolean)
  const canon = (raw: string) => codes.find((c) => norm(c) === norm(raw)) ?? raw.trim()
  const out: Draft[] = []

  const byId = new Map(tasks.map((t) => [t.id, t]))
  const isAcademic = (t: Task) => (!!educationAreaId && t.area_id === educationAreaId) || taskCourses(t, codes).length > 0
  for (const t of tasks) {
    if (!isAcademic(t)) continue
    // An undated step belongs to its parent assignment, so do not count it twice.
    const parent = t.parent_id ? byId.get(t.parent_id) : undefined
    if (parent && !t.due_date && isAcademic(parent)) continue
    const c = taskCourses(t, codes)
    const day = validDay(t.due_date)
    const done = t.status === 'done'
    const courseId = offeringFor(c, day, courses)
    out.push({
      key: `task:${t.id}`,
      source: 'task',
      title: t.title,
      kind: 'assignment',
      courses: c,
      courseId,
      day,
      time: day ? (t.due_time ?? null) : null,
      status: done ? 'done' : t.status === 'dropped' ? 'cancelled' : 'open',
      completedAt: done ? t.completed_at : null,
      completable: true,
      refs: [{ source: 'task', id: t.id, courseId, done }],
      task: t,
    })
  }

  for (const k of keyDates) {
    const c = (k.course ?? '').split(/[,/]/).map((x) => x.trim()).filter(Boolean).map(canon)
    if (k.area_key && k.area_key !== 'education' && !c.some((x) => codes.includes(x))) continue
    const kind: WorkKind = k.kind === 'exam' ? 'exam' : k.kind === 'deadline' ? 'assignment' : 'date'
    const day = validDay(k.day)
    const done = isTrue(k.done)
    const courseId = offeringFor(c, day, courses)
    out.push({
      key: `key_date:${k.id}`,
      source: 'key_date',
      title: k.title,
      kind,
      courses: c,
      courseId,
      day,
      time: null,
      status: done ? 'done' : 'open',
      completedAt: null,
      completable: kind !== 'date',
      refs: [{ source: 'key_date', id: k.id, courseId, done }],
      keyDate: k,
      // A finished course no longer owes anything; its unchecked dates are history, not done.
      ended: courses.some((x) => x.id === courseId && x.status === 'done'),
    })
  }

  for (const course of courses) {
    const list = parseMeta(course.meta).deliverables
    if (!Array.isArray(list)) continue
    list.forEach((d, i) => {
      if (!d?.name) return
      const status: WorkStatus =
        course.status === 'dropped' || CANCELLED_STATUS.test(d.status ?? '')
          ? 'cancelled'
          : DONE_STATUS.test(d.status ?? '')
            ? 'done'
            : 'open'
      const id = d.id || `#${i}`
      out.push({
        key: `deliverable:${course.id}:${id}`,
        source: 'deliverable',
        title: d.name,
        kind: /exam|quiz|test|midterm|final/i.test(d.kind ?? '') ? 'exam' : 'assignment',
        courses: [course.code],
        courseId: course.id,
        day: validDay(d.due),
        time: null,
        status,
        completedAt: null,
        completable: !!d.id,
        refs: [{ source: 'deliverable', id, courseId: course.id, done: status === 'done' }],
        deliverable: d,
        ended: course.status === 'done',
      })
    })
  }

  for (const e of events) {
    if (!isCanvasWork(e)) continue
    const code = canvasCourseOf(e.title)
    const c = code ? [canon(code)] : []
    const start = new Date(e.starts_at)
    if (!Number.isFinite(start.getTime())) continue
    const day = e.all_day ? validDay(e.starts_at) : dayKey(start)
    const title = e.title.replace(/\s*\[[^\]]+\]\s*$/, '').replace(/^HW \| /, 'HW ').trim()
    out.push({
      key: `calendar:${e.id}`,
      source: 'calendar',
      title,
      kind: EXAM_WORDS.test(title) ? 'exam' : 'assignment',
      courses: c,
      courseId: offeringFor(c, day, courses),
      day,
      time: e.all_day ? null : detroitHHMM(start),
      status: 'open',
      completedAt: null,
      completable: false,
      refs: [{ source: 'calendar', id: e.id, courseId: null, done: false }],
      event: e,
    })
  }

  return out
}

const RANK: Record<WorkSource, number> = { task: 0, key_date: 1, deliverable: 2, calendar: 3 }

/** Title without the course code or punctuation. Numbers stay, so "HW 1" is not "HW 10". */
function titleKey(d: Draft): string {
  let s = d.title
  for (const code of d.courses) {
    const re = codeRe(code)
    if (re) s = s.replace(new RegExp(re.source, 'gi'), ' ')
  }
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Same course and title, or null when either is unknown. */
function identity(d: Draft): string | null {
  const t = titleKey(d)
  if (!t || !d.courses.length) return null
  return `${d.courses.map(norm).sort().join('+')}|${d.courseId ?? ''}|${t}`
}

/**
 * Merges confirmed duplicates. The highest-ranked record (task first) decides status, so
 * reopening a task reopens the item even if a key date beside it is still checked.
 * Cancelled records never merge, and two records of one kind are always two assignments.
 */
function merge(all: Draft[]): Draft[] {
  const groups = new Map<string, Draft[]>()
  const out: Draft[] = []
  for (const d of all) {
    const id = identity(d)
    if (!id || d.status === 'cancelled') {
      out.push(d)
      continue
    }
    const key = `${id}|${d.day ?? ''}`
    groups.set(key, [...(groups.get(key) ?? []), d])
  }
  for (const group of groups.values()) {
    const sources = new Set(group.map((d) => d.source))
    if (sources.size !== group.length) {
      out.push(...group)
      continue
    }
    const [head, ...rest] = [...group].sort((a, b) => RANK[a.source] - RANK[b.source]) as [Draft, ...Draft[]]
    for (const d of rest) {
      head.refs.push(...d.refs)
      head.keyDate ??= d.keyDate
      head.deliverable ??= d.deliverable
      head.event ??= d.event
      if (d.kind === 'exam') head.kind = 'exam'
      head.completable ||= d.completable
    }
    out.push(head)
  }
  return out
}

export function buildWork(input: WorkInput, now: Date = new Date()): WorkItem[] {
  const today = dayKey(now)
  const clock = detroitHHMM(now)

  const items = merge(drafts(input)).map((d): WorkItem => {
    const { ended, ...item } = d
    const daysAway = d.day ? daysBetween(today, d.day) : null
    // Only work someone can finish goes overdue. An exam or date that passed is just past.
    const canBeLate = d.source === 'task' || (d.completable && d.kind === 'assignment')
    let bucket: WorkBucket
    if (d.status !== 'open') bucket = d.status
    else if (ended) bucket = 'past'
    else if (daysAway == null) bucket = 'undated'
    else if (daysAway < 0 || (daysAway === 0 && !!d.time && d.time < clock)) bucket = canBeLate ? 'overdue' : 'past'
    else bucket = daysAway === 0 ? 'today' : daysAway <= 7 ? 'week' : 'later'
    return { ...item, daysAway, bucket, similar: [] }
  })

  const near = new Map<string, WorkItem[]>()
  for (const it of items) {
    const id = it.status === 'cancelled' ? null : identity(it)
    if (id) near.set(id, [...(near.get(id) ?? []), it])
  }
  for (const group of near.values()) {
    for (const a of group) a.similar = group.filter((b) => b !== a && b.day !== a.day).map((b) => b.key)
  }

  return items.sort(
    (a, b) =>
      (a.day ?? '9999').localeCompare(b.day ?? '9999') ||
      (a.time ?? '99').localeCompare(b.time ?? '99') ||
      a.title.localeCompare(b.title),
  )
}

/** Still to happen or still owed: what the dashboard and class page both list. */
export const isOutstanding = (it: WorkItem) => it.status === 'open' && it.bucket !== 'past'

/** Over a month late. Still owed, but listed as one bundle so it doesn't bury current work. */
export const LONG_OVERDUE_DAYS = 30
export const isLongOverdue = (it: Pick<WorkItem, 'bucket' | 'daysAway'>) =>
  it.bucket === 'overdue' && it.daysAway != null && it.daysAway < -LONG_OVERDUE_DAYS

/** Items for one class. With a repeated course code, other offerings' work is left out. */
export function workForCourse(items: WorkItem[], course: { id?: string; code: string }): WorkItem[] {
  return items.filter(
    (it) => it.courses.some((c) => norm(c) === norm(course.code)) && (!course.id || !it.courseId || it.courseId === course.id),
  )
}

/** Recorded completions over recorded assignments. `ratio` is null when there are none. */
export function progressOf(items: WorkItem[]): Progress {
  const mine = items.filter(
    (it) => it.kind === 'assignment' && it.completable && it.bucket !== 'cancelled' && it.bucket !== 'past',
  )
  const done = mine.filter((it) => it.status === 'done').length
  const overdue = mine.filter((it) => it.bucket === 'overdue').length
  return { done, total: mine.length, overdue, ratio: mine.length ? done / mine.length : null }
}

/**
 * The views both pages need. Plain dates (term, event) are only in `dates`, not in `groups`.
 * `progress` is null until every stored source has answered: a partial count would mislead.
 */
export function summarizeWork(items: WorkItem[], sources: WorkSources) {
  const groups: Record<WorkBucket, WorkItem[]> = {
    overdue: [], today: [], week: [], later: [], undated: [], past: [], done: [], cancelled: [],
  }
  for (const it of items) if (it.kind !== 'date') groups[it.bucket].push(it)
  groups.done.sort((a, b) => (b.completedAt ?? b.day ?? '').localeCompare(a.completedAt ?? a.day ?? ''))

  const ahead = (it: WorkItem) => it.status === 'open' && it.bucket !== 'past' && (it.daysAway == null || it.daysAway >= 0)
  const states = [sources.tasks, sources.keyDates, sources.courses]
  const complete = states.every((s) => s === 'ok' || s === 'stale')

  return {
    items,
    groups,
    exams: items.filter((it) => it.kind === 'exam' && ahead(it)),
    dates: items.filter((it) => it.kind === 'date' && ahead(it)),
    sources,
    loading: states.includes('loading'),
    /** True only when an empty list really means there is no recorded work. */
    complete,
    stale: states.includes('stale'),
    progress: complete ? progressOf(items) : null,
  }
}

function rowState(t: RowTable, rows: unknown[] | null): SourceState {
  return rowsFailure(t) ?? (rows ? 'ok' : 'loading')
}

export function useAcademicWork(course?: { id?: string; code: string }) {
  const tasks = useStore((s) => s.tasks)
  const events = useStore((s) => s.events)
  const loaded = useStore((s) => s.loaded || s.demo)
  const educationAreaId = useStore((s) => s.areas.find((a) => a.key === 'education')?.id)
  const courses = useRows<Course>('courses')
  const [keyDates] = useKeyDates()

  const all = buildWork({ tasks, events, educationAreaId, courses: courses ?? [], keyDates: keyDates ?? [] })
  return summarizeWork(course ? workForCourse(all, course) : all, {
    tasks: loaded ? 'ok' : 'loading',
    keyDates: rowState('key_dates', keyDates),
    courses: rowState('courses', courses),
    canvas: events.some(isCanvasWork) ? 'present' : 'none',
  })
}

/**
 * Explicitly completes or reopens an item in every record behind it. Also restores a
 * cancelled task when `done` is false. Returns false when nothing can be written.
 */
export async function setWorkDone(item: WorkItem, done: boolean): Promise<boolean> {
  if (!item.completable) return false
  let wrote = false
  for (const ref of item.refs) {
    // Leave records already in that state alone, so a completion time is not rewritten.
    if (ref.done === done && item.status !== 'cancelled') wrote = true
    else if (ref.source === 'task') {
      await setTaskDone(ref.id, done)
    } else if (ref.source === 'key_date') {
      await patchRow('key_dates', ref.id, { done })
    } else if (ref.source === 'deliverable') {
      // Re-read the course so other meta fields and earlier checks are not overwritten.
      const course = peekRows<Course>('courses')?.find((c) => c.id === ref.courseId)
      const meta = parseMeta(course?.meta)
      if (!course || !meta.deliverables?.some((d) => d.id === ref.id)) continue
      const deliverables = meta.deliverables.map((d) => (d.id === ref.id ? { ...d, status: done ? 'done' : 'upcoming' } : d))
      await patchRow('courses', course.id, { meta: { ...meta, deliverables } })
    } else continue
    wrote = true
  }
  return wrote
}
