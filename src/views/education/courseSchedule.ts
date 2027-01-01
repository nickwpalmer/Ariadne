import { daysBetween, today } from '../../lib/dates'
import type { CourseMeta } from '../../lib/types'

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

