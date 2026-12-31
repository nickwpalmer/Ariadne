import { addDays, daysBetween, detroitHHMM, dayKey, fromKey, today } from '../../lib/dates'
import type { CourseMeta } from '../../lib/types'

/** One weekly meeting (day 0 = Sunday). Times are 24-hour "HH:MM". */
export type Pattern = { dow: number; start: string; end: string; type?: string; room?: string }
export type Meeting = { day: string; start: string; end: string; type?: string; room?: string; inProgress: boolean }

const DOW: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`

/** "Tue/Thu 4:30-6:10 PM · Hall 201" → patterns. Returns [] when it can't be read with confidence. */
export function parseMeets(meets: string | null | undefined): Pattern[] {
  if (!meets) return []
  const [head, ...rest] = meets.split('·')
  const room = rest.join('·').trim() || undefined
  const days = [...head!.matchAll(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*/gi)].map((m) => DOW[m[1]!.toLowerCase()]!)
  const t = head!.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
  if (!days.length || !t) return []
  const sh = Number(t[1])
  const eh = Number(t[4])
  const ap2 = t[6]?.toLowerCase()
  const ap1 = t[3]?.toLowerCase() ?? ap2
  const to24 = (h: number, ap?: string) => (ap === 'pm' ? (h % 12) + 12 : ap === 'am' ? h % 12 : h)
  let s = to24(sh, ap1)
  const e = to24(eh, ap2)
  // "11-1 PM": the start inherits PM, which would land after the end — fall back to AM.
  if (!t[3] && ap2 === 'pm' && s > e) s -= 12
  return [...new Set(days)].map((dow) => ({ dow, start: hhmm(s, Number(t[2] ?? 0)), end: hhmm(e, Number(t[5] ?? 0)), room }))
}

export function patternsFor(meta: CourseMeta, meets: string | null | undefined): Pattern[] {
  const sessions = (meta.sessions ?? [])
    .map((s) => ({ dow: DOW[s.day.slice(0, 3).toLowerCase()] as number | undefined, start: s.start, end: s.end, type: s.type, room: s.room }))
    .filter((p) => p.dow != null && /^\d{1,2}:\d{2}$/.test(p.start))
    .map((p): Pattern => ({ ...p, dow: p.dow!, start: p.start.padStart(5, '0'), end: p.end.padStart(5, '0') }))
  return sessions.length ? sessions : parseMeets(meets)
}

/** Next meeting that has not ended, inside the term window. Looks ahead ~4 months. */
export function nextMeeting(pats: Pattern[], startsOn: string | null, endsOn: string | null, now: Date = new Date()): Meeting | null {
  if (!pats.length) return null
  const t0 = dayKey(now)
  const nowHM = detroitHHMM(now)
  let from = startsOn && startsOn > t0 ? startsOn : t0
  for (let i = 0; i < 130; i++) {
    const day = dayKey(addDays(fromKey(from), i))
    if (endsOn && day > endsOn) return null
    const dow = fromKey(day).getUTCDay()
    const todays = pats.filter((p) => p.dow === dow).sort((a, b) => a.start.localeCompare(b.start))
    for (const p of todays) {
      if (day === t0 && p.end <= nowHM) continue
      return { day, start: p.start, end: p.end, type: p.type, room: p.room, inProgress: day === t0 && p.start <= nowHM }
    }
  }
  return null
}

/** Whole-term position for the thread timeline. */
export function termSpan(startsOn: string | null, endsOn: string | null) {
  if (!startsOn || !endsOn || endsOn <= startsOn) return null
  const total = daysBetween(startsOn, endsOn)
  const gone = daysBetween(startsOn, today())
  const pct = Math.max(0, Math.min(1, gone / Math.max(1, total)))
  const week = Math.floor(gone / 7) + 1
  const weeks = Math.ceil((total + 1) / 7)
  const state: 'before' | 'during' | 'after' = gone < 0 ? 'before' : gone > total ? 'after' : 'during'
  return { total, gone, pct, week, weeks, state, at: (day: string) => Math.max(0, Math.min(1, daysBetween(startsOn, day) / Math.max(1, total))) }
}

/** A link with no real path is a shared portal, not this class. Label it honestly. */
export function isPortalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    const parts = u.pathname.split('/').filter(Boolean)
    if (/canvas|instructure|lms/i.test(u.hostname) || /canvas/i.test(url)) return !parts.includes('courses')
    return parts.length === 0
  } catch {
    return false
  }
}

export function linkLabels(meta: CourseMeta) {
  const canvas = meta.canvas_url || meta.canvasUrl
  return {
    canvas: canvas ? { url: canvas, label: isPortalUrl(canvas) ? 'Canvas (all courses)' : 'Canvas' } : null,
    folder: meta.driveUrl ? { url: meta.driveUrl, label: 'Class folder' } : null,
    syllabus: meta.syllabus_url ? { url: meta.syllabus_url, label: 'Syllabus' } : null,
  }
}

/** Only allow safe schemes on user-entered links. */
export function safeHref(url: string): string {
  return /^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
}

export function relDay(day: string): string {
  const n = daysBetween(today(), day)
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n < 0 ? `${-n}d ago` : n < 7 ? `In ${n} days` : n < 14 ? 'Next week' : `In ${Math.round(n / 7)} weeks`
}

export function clock12(t: string): string {
  const [h, m] = t.split(':').map(Number)
  const h12 = (h! % 12) || 12
  return `${h12}${m ? ':' + String(m).padStart(2, '0') : ':00'} ${h! >= 12 ? 'PM' : 'AM'}`
}

const EDITABLE_META_KEYS = [
  'color',
  'icon',
  'room',
  'office_hours',
  'instructor_email',
  'canvas_url',
  'canvasUrl',
  'driveUrl',
  'syllabus_url',
  'links',
] as const

/** Merge edited appearance/link fields onto existing CourseMeta without dropping schedule, prep, units, or other fields. */
export function mergeCourseMeta(existing: CourseMeta, draft: CourseMeta): CourseMeta | null {
  const base: CourseMeta = { ...existing }
  for (const key of EDITABLE_META_KEYS) delete base[key]
  const cleanLinks = (draft.links ?? []).filter((l) => l.label.trim() && l.url.trim())
  const canvasUrl = (draft.canvas_url ?? '').trim()
  const driveUrl = (draft.driveUrl ?? '').trim()
  const syllabusUrl = (draft.syllabus_url ?? '').trim()
  const next: CourseMeta = {
    ...base,
    ...(draft.color ? { color: draft.color } : {}),
    ...(draft.icon ? { icon: draft.icon } : {}),
    ...(draft.room?.trim() ? { room: draft.room.trim() } : {}),
    ...(draft.office_hours?.trim() ? { office_hours: draft.office_hours.trim() } : {}),
    ...(draft.instructor_email?.trim() ? { instructor_email: draft.instructor_email.trim() } : {}),
    ...(canvasUrl ? { canvas_url: canvasUrl } : {}),
    ...(driveUrl ? { driveUrl } : {}),
    ...(syllabusUrl ? { syllabus_url: syllabusUrl } : {}),
    ...(cleanLinks.length ? { links: cleanLinks } : {}),
  }
  return Object.keys(next).length ? next : null
}

